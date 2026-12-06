use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Serialize;

use crate::task_core::operations::{
    get_operation, prepare_operation, transition_operation, NewOperation, OperationState,
};
use crate::task_core::{TaskError, TaskService};

use super::{
    default_config_path, load_config, ApprovalTicket, McpConfig, McpError, McpHost, ServerStatus,
    ToolCallOutput, ToolSafety, ToolView,
};

pub struct McpRuntime {
    host: Arc<McpHost>,
    write_tickets: Mutex<HashMap<String, ApprovalTicket>>,
    restores: Mutex<HashMap<String, RestoreState>>,
    restore_links: Mutex<HashMap<String, String>>,
}

#[derive(Debug, Clone)]
struct RestoreState {
    task_id: String,
    attempt_id: String,
    server_id: String,
    tool: String,
    restore_tool: Option<String>,
    restore_arguments: serde_json::Map<String, serde_json::Value>,
    before: serde_json::Value,
    after: serde_json::Value,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteOutcome {
    pub output: ToolCallOutput,
    pub before: serde_json::Value,
    pub after: serde_json::Value,
    pub restore_available: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WritePreview {
    pub operation_id: String,
    pub server_id: String,
    pub tool: String,
    pub summary: String,
    pub impact: String,
    pub arguments: Vec<super::ApprovalArgument>,
    pub expires_at_ms: u64,
}

fn task_error(error: TaskError) -> McpError {
    McpError::new(error.code(), "操作台账暂时不可用")
}

impl McpRuntime {
    pub fn new(host: McpHost) -> Self {
        Self {
            host: Arc::new(host),
            write_tickets: Mutex::new(HashMap::new()),
            restores: Mutex::new(HashMap::new()),
            restore_links: Mutex::new(HashMap::new()),
        }
    }

    pub async fn prepare_write(
        &self,
        tasks: &TaskService,
        task_id: &str,
        attempt_id: &str,
        server_id: &str,
        tool: &str,
        arguments: serde_json::Map<String, serde_json::Value>,
    ) -> Result<WritePreview, McpError> {
        let task = tasks.get(task_id).map_err(task_error)?;
        if task.attempt_id != attempt_id {
            return Err(McpError::new("ARGS_CHANGED", "任务执行尝试已变化"));
        }
        let ticket = self
            .host
            .prepare_write(server_id, tool, arguments, now_ms())
            .await?;
        prepare_operation(
            tasks.database(),
            NewOperation {
                operation_id: ticket.operation_id.clone(),
                task_id: task.task_id,
                attempt_id: task.attempt_id,
                server_id: Some(server_id.to_string()),
                tool_name: tool.to_string(),
                arguments_hash: ticket.args_digest.clone(),
                created_at: format!("unix-ms:{:020}", now_ms()),
            },
        )
        .map_err(task_error)?;
        self.write_tickets
            .lock()
            .map_err(|_| McpError::new("INTERNAL", "写授权状态不可用"))?
            .insert(ticket.operation_id.clone(), ticket.clone());
        Ok(WritePreview {
            operation_id: ticket.operation_id,
            server_id: ticket.server_id,
            tool: ticket.tool,
            summary: ticket.summary,
            impact: ticket.impact,
            arguments: ticket.arguments,
            expires_at_ms: ticket.expires_at_ms,
        })
    }

    pub async fn confirm_write(
        &self,
        tasks: &TaskService,
        operation_id: &str,
        arguments: serde_json::Map<String, serde_json::Value>,
    ) -> Result<WriteOutcome, McpError> {
        let ticket = self
            .write_tickets
            .lock()
            .map_err(|_| McpError::new("INTERNAL", "写授权状态不可用"))?
            .remove(operation_id)
            .ok_or_else(|| McpError::new("APPROVAL_REQUIRED", "写授权不存在或已使用"))?;
        let now = format!("unix-ms:{:020}", now_ms());
        transition_operation(
            tasks.database(),
            operation_id,
            OperationState::Executing,
            "CONFIRMED",
            &now,
        )
        .map_err(task_error)?;
        let result = self
            .host
            .call_tool(
                &ticket.server_id,
                &ticket.tool,
                arguments,
                Some(&ticket),
                now_ms(),
            )
            .await;
        match result {
            Ok(output) => {
                transition_operation(
                    tasks.database(),
                    operation_id,
                    OperationState::Done,
                    "TOOL_DONE",
                    &format!("unix-ms:{:020}", now_ms()),
                )
                .map_err(task_error)?;
                let structured = output.structured_content.clone();
                let before = structured
                    .as_ref()
                    .and_then(|value| value.get("before"))
                    .cloned()
                    .unwrap_or(serde_json::Value::Null);
                let after = structured
                    .as_ref()
                    .and_then(|value| value.get("after"))
                    .cloned()
                    .unwrap_or(serde_json::Value::Null);
                let restore_object = structured
                    .as_ref()
                    .and_then(|value| value.get("restore"))
                    .and_then(serde_json::Value::as_object);
                let restore_tool = restore_object
                    .and_then(|value| value.get("tool"))
                    .and_then(serde_json::Value::as_str)
                    .map(str::to_string);
                let restore_arguments = if restore_tool.is_some() {
                    restore_object
                        .and_then(|value| value.get("arguments"))
                        .and_then(serde_json::Value::as_object)
                        .cloned()
                } else {
                    restore_object.cloned()
                };
                let restore_available = restore_arguments.is_some();
                if let Some(restore_arguments) = restore_arguments {
                    let operation = get_operation(tasks.database(), operation_id)
                        .map_err(task_error)?;
                    self.restores
                        .lock()
                        .map_err(|_| McpError::new("INTERNAL", "恢复状态不可用"))?
                        .insert(
                            operation_id.to_string(),
                            RestoreState {
                                task_id: operation.task_id,
                                attempt_id: operation.attempt_id,
                                server_id: ticket.server_id.clone(),
                                tool: ticket.tool.clone(),
                                restore_tool,
                                restore_arguments,
                                before: before.clone(),
                                after: after.clone(),
                            },
                        );
                }
                Ok(WriteOutcome {
                    output,
                    before,
                    after,
                    restore_available,
                })
            }
            Err(error) => {
                let state = if matches!(error.code, "TIMEOUT" | "UPSTREAM" | "OUTCOME_UNKNOWN") {
                    OperationState::OutcomeUnknown
                } else {
                    OperationState::Failed
                };
                let _ = transition_operation(
                    tasks.database(),
                    operation_id,
                    state,
                    "TOOL_FAILED",
                    &format!("unix-ms:{:020}", now_ms()),
                );
                Err(error)
            }
        }
    }

    pub fn cancel_write(&self, tasks: &TaskService, operation_id: &str) -> Result<(), McpError> {
        self.write_tickets
            .lock()
            .map_err(|_| McpError::new("INTERNAL", "写授权状态不可用"))?
            .remove(operation_id)
            .ok_or_else(|| McpError::new("APPROVAL_REQUIRED", "写授权不存在或已使用"))?;
        transition_operation(
            tasks.database(),
            operation_id,
            OperationState::Failed,
            "WRITE_CANCELLED",
            &format!("unix-ms:{:020}", now_ms()),
        )
        .map_err(task_error)?;
        Ok(())
    }

    pub async fn prepare_restore(
        &self,
        tasks: &TaskService,
        original_operation_id: &str,
    ) -> Result<WritePreview, McpError> {
        let state = self
            .restores
            .lock()
            .map_err(|_| McpError::new("INTERNAL", "恢复状态不可用"))?
            .get(original_operation_id)
            .cloned()
            .ok_or_else(|| McpError::new("RESTORE_UNAVAILABLE", "没有可核验的恢复信息"))?;
        let task = tasks.get(&state.task_id).map_err(task_error)?;
        if task.attempt_id != state.attempt_id {
            return Err(McpError::new("RESTORE_UNAVAILABLE", "任务尝试已变化，不能恢复"));
        }
        let restore_tool = state.restore_tool.as_deref().unwrap_or(&state.tool);
        let ticket = self
            .host
            .prepare_write(
                &state.server_id,
                restore_tool,
                state.restore_arguments.clone(),
                now_ms(),
            )
            .await?;
        prepare_operation(
            tasks.database(),
            NewOperation {
                operation_id: ticket.operation_id.clone(),
                task_id: state.task_id.clone(),
                attempt_id: state.attempt_id.clone(),
                server_id: Some(state.server_id.clone()),
                tool_name: state.tool.clone(),
                arguments_hash: ticket.args_digest.clone(),
                created_at: format!("unix-ms:{:020}", now_ms()),
            },
        )
        .map_err(task_error)?;
        self.write_tickets
            .lock()
            .map_err(|_| McpError::new("INTERNAL", "写授权状态不可用"))?
            .insert(ticket.operation_id.clone(), ticket.clone());
        self.restore_links
            .lock()
            .map_err(|_| McpError::new("INTERNAL", "恢复状态不可用"))?
            .insert(ticket.operation_id.clone(), original_operation_id.to_string());
        Ok(WritePreview {
            operation_id: ticket.operation_id,
            server_id: ticket.server_id,
            tool: ticket.tool,
            summary: format!("恢复 · {}", ticket.summary),
            impact: "恢复到执行前状态".into(),
            arguments: ticket.arguments,
            expires_at_ms: ticket.expires_at_ms,
        })
    }

    pub async fn confirm_restore(
        &self,
        tasks: &TaskService,
        operation_id: &str,
    ) -> Result<WriteOutcome, McpError> {
        let existing_ticket = self
            .write_tickets
            .lock()
            .map_err(|_| McpError::new("INTERNAL", "写授权状态不可用"))?
            .remove(operation_id);
        let original = if let Some(_) = existing_ticket {
            Some(
                self.restore_links
                    .lock()
                    .map_err(|_| McpError::new("INTERNAL", "恢复状态不可用"))?
                    .remove(operation_id)
                    .ok_or_else(|| McpError::new("RESTORE_UNAVAILABLE", "恢复关联不存在"))?,
            )
        } else {
            self.restore_links
                .lock()
                .map_err(|_| McpError::new("INTERNAL", "恢复状态不可用"))?
                .get(operation_id)
                .cloned()
        };
        let original = original.ok_or_else(|| {
            McpError::new("APPROVAL_REQUIRED", "恢复授权不存在或已使用")
        })?;
        let _ = self
            .restore_links
            .lock()
            .map_err(|_| McpError::new("INTERNAL", "恢复状态不可用"))?
            .remove(operation_id);
        let state = self
            .restores
            .lock()
            .map_err(|_| McpError::new("INTERNAL", "恢复状态不可用"))?
            .get(&original)
            .cloned()
            .ok_or_else(|| McpError::new("RESTORE_UNAVAILABLE", "恢复信息已失效"))?;
        let ticket = if let Some(ticket) = existing_ticket {
            ticket
        } else {
            let operation = get_operation(tasks.database(), operation_id).map_err(task_error)?;
            if operation.state != OperationState::Prepared {
                return Err(McpError::new(
                    "APPROVAL_REQUIRED",
                    "恢复授权不存在或已使用",
                ));
            }
            let restore_tool = state.restore_tool.as_deref().unwrap_or(&state.tool);
            self.host
                .prepare_write(
                    &state.server_id,
                    restore_tool,
                    state.restore_arguments.clone(),
                    now_ms(),
                )
                .await?
        };
        transition_operation(
            tasks.database(),
            operation_id,
            OperationState::Executing,
            "RESTORE_CONFIRMED",
            &format!("unix-ms:{:020}", now_ms()),
        )
        .map_err(task_error)?;
        let result = self
            .host
            .call_tool(
                &ticket.server_id,
                &ticket.tool,
                state.restore_arguments.clone(),
                Some(&ticket),
                now_ms(),
            )
            .await;
        match result {
            Ok(output) => {
                transition_operation(
                    tasks.database(),
                    operation_id,
                    OperationState::Done,
                    "RESTORE_DONE",
                    &format!("unix-ms:{:020}", now_ms()),
                )
                .map_err(task_error)?;
                transition_operation(
                    tasks.database(),
                    &original,
                    OperationState::Undone,
                    "RESTORED",
                    &format!("unix-ms:{:020}", now_ms()),
                )
                .map_err(task_error)?;
                self.restores
                    .lock()
                    .map_err(|_| McpError::new("INTERNAL", "恢复状态不可用"))?
                    .remove(&original);
                Ok(WriteOutcome {
                    output,
                    before: state.after,
                    after: state.before,
                    restore_available: false,
                })
            }
            Err(error) => {
                let _ = transition_operation(
                    tasks.database(),
                    operation_id,
                    OperationState::Failed,
                    "RESTORE_FAILED",
                    &format!("unix-ms:{:020}", now_ms()),
                );
                Err(error)
            }
        }
    }

    pub fn cancel_restore(
        &self,
        tasks: &TaskService,
        operation_id: &str,
    ) -> Result<(), McpError> {
        self.write_tickets
            .lock()
            .map_err(|_| McpError::new("INTERNAL", "写授权状态不可用"))?
            .remove(operation_id)
            .ok_or_else(|| McpError::new("APPROVAL_REQUIRED", "恢复授权不存在或已使用"))?;
        self.restore_links
            .lock()
            .map_err(|_| McpError::new("INTERNAL", "恢复状态不可用"))?
            .remove(operation_id);
        transition_operation(
            tasks.database(),
            operation_id,
            OperationState::Failed,
            "RESTORE_CANCELLED",
            &format!("unix-ms:{:020}", now_ms()),
        )
        .map_err(task_error)?;
        Ok(())
    }

    pub fn load_default() -> Result<Self, McpError> {
        let config_path = default_config_path();
        let config = match config_path.as_deref() {
            Some(path) => load_config(path)?,
            None => McpConfig::default(),
        };
        Ok(Self::new(McpHost::new(
            config,
            config_path,
            Duration::from_secs(10),
            Duration::from_secs(60),
        )))
    }

    pub fn list_servers(&self) -> Vec<ServerStatus> {
        self.host.list_servers()
    }

    pub fn config_path(&self) -> Option<std::path::PathBuf> {
        self.host.config_path()
    }

    pub fn server_configs(&self) -> Vec<crate::connector::mcp::McpServerConfig> {
        self.host.server_configs()
    }

    pub async fn set_allowed_tools(
        &self,
        server_id: &str,
        tools: Vec<String>,
    ) -> Result<(), McpError> {
        let available = self.host.list_tools(server_id).await?;
        for tool in &tools {
            if !available.iter().any(|item| &item.name == tool) {
                return Err(McpError::new("UNKNOWN_TOOL", "工具不在当前服务清单中"));
            }
        }
        self.host.set_allowed_tools(server_id, tools).await
    }

    pub async fn enable(&self, server_id: &str) -> Result<(), McpError> {
        self.host.enable(server_id).await
    }

    pub async fn disable(&self, server_id: &str) -> Result<(), McpError> {
        self.host.disable(server_id).await
    }

    pub async fn list_tools(&self, server_id: &str) -> Result<Vec<ToolView>, McpError> {
        self.host.list_tools(server_id).await
    }

    pub async fn call_read_only(
        &self,
        server_id: &str,
        tool: &str,
        arguments: serde_json::Map<String, serde_json::Value>,
    ) -> Result<ToolCallOutput, McpError> {
        let tools = self.host.list_tools(server_id).await?;
        read_only_tool(&tools, tool)?;
        self.host
            .call_tool(server_id, tool, arguments, None, now_ms())
            .await
    }
}

pub fn read_only_tool<'a>(tools: &'a [ToolView], tool: &str) -> Result<&'a ToolView, McpError> {
    let view = tools
        .iter()
        .find(|view| view.name == tool)
        .ok_or_else(|| McpError::new("UNKNOWN_TOOL", "工具未由服务声明"))?;
    if view.safety != ToolSafety::ReadOnly {
        return Err(McpError::new(
            "MCP_WRITE_NOT_AVAILABLE",
            "当前只开放只读工具，写操作需要后续审批阶段",
        ));
    }
    Ok(view)
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::read_only_tool;
    use crate::connector::mcp::{ToolSafety, ToolView};

    fn tool(name: &str, safety: ToolSafety) -> ToolView {
        ToolView {
            name: name.into(),
            title: None,
            description: None,
            input_schema: serde_json::json!({"type": "object"}),
            output_schema: None,
            destructive_hint: false,
            safety,
        }
    }

    #[test]
    fn allows_read_only_and_rejects_write_and_unknown_tools() {
        let tools = vec![
            tool("read_scene", ToolSafety::ReadOnly),
            tool("write_scene", ToolSafety::Write),
        ];
        assert_eq!(
            read_only_tool(&tools, "read_scene").unwrap().name,
            "read_scene"
        );
        assert_eq!(
            read_only_tool(&tools, "write_scene").unwrap_err().code,
            "MCP_WRITE_NOT_AVAILABLE"
        );
        assert_eq!(
            read_only_tool(&tools, "missing").unwrap_err().code,
            "UNKNOWN_TOOL"
        );
    }
}
