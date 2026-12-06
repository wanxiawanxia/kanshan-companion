use std::sync::Arc;

use serde::Serialize;
use tauri::{AppHandle, Emitter, State, WebviewWindow};

use crate::error::{AppError, AppResult};
use crate::window::WORKBENCH_LABEL;

use crate::chat::ChatHistory;
use crate::connector::mcp::McpRuntime;
use crate::model::{ModelClient, ModelMessage, ModelSettings, StreamEvent};

use super::events::TaskEventRecord;
use super::planner::{
    parse_model_plan, ExecutionPlan, ToolBinding, PLAN_SYSTEM_PROMPT,
};
use super::repository::TaskRecord;
use super::status::TaskStatus;
use super::{EscalationInput, TaskService};

const MAIN_SESSION: &str = "main";

fn ensure_main_session(session_id: &str) -> AppResult<()> {
    if session_id != MAIN_SESSION {
        return Err(AppError::new("TASK_NOT_FOUND", "任务不存在或无权访问"));
    }
    Ok(())
}

fn ensure_main_task(task: &TaskRecord) -> AppResult<()> {
    ensure_main_session(&task.session_id)
}

#[cfg(test)]
mod tests {
    use super::{ensure_main_session, MAIN_SESSION};

    #[test]
    fn only_main_session_is_visible_in_this_phase() {
        assert!(ensure_main_session(MAIN_SESSION).is_ok());
        assert_eq!(
            ensure_main_session("other-session").unwrap_err().code,
            "TASK_NOT_FOUND"
        );
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskView {
    pub task_id: String,
    pub session_id: String,
    pub source_client_message_id: String,
    pub attempt_id: String,
    pub module_id: Option<String>,
    pub module_version: Option<String>,
    pub project_id: Option<String>,
    pub mode: String,
    pub status: String,
    pub created_at: String,
    pub updated_at: String,
    pub row_version: i64,
}

impl From<TaskRecord> for TaskView {
    fn from(task: TaskRecord) -> Self {
        Self {
            task_id: task.task_id,
            session_id: task.session_id,
            source_client_message_id: task.source_client_message_id,
            attempt_id: task.attempt_id,
            module_id: task.module_id,
            module_version: task.module_version,
            project_id: task.project_id,
            mode: task.mode,
            status: task.status.as_str().to_string(),
            created_at: task.created_at,
            updated_at: task.updated_at,
            row_version: task.row_version,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskEventView {
    pub event_id: String,
    pub task_id: String,
    pub attempt_id: String,
    pub sequence: i64,
    pub kind: String,
    pub payload: serde_json::Value,
    pub occurred_at: String,
}

impl From<TaskEventRecord> for TaskEventView {
    fn from(event: TaskEventRecord) -> Self {
        Self {
            event_id: event.event_id,
            task_id: event.task_id,
            attempt_id: event.attempt_id,
            sequence: event.sequence,
            kind: event.kind,
            payload: event.payload,
            occurred_at: event.occurred_at,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskMutationView {
    pub task: TaskView,
    pub created: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadOnlyStepResult {
    pub step_id: String,
    pub server_id: String,
    pub tool: String,
    pub is_error: bool,
    pub content_preview: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadOnlyExecutionView {
    pub task: TaskView,
    pub plan: ExecutionPlan,
    pub results: Vec<ReadOnlyStepResult>,
    pub waiting_approval: bool,
    pub cancelled: bool,
}

fn ensure_workbench(window: &WebviewWindow) -> AppResult<()> {
    if window.label() != WORKBENCH_LABEL {
        return Err(AppError::new("WINDOW_SCOPE", "任务命令只允许工作台调用"));
    }
    Ok(())
}

fn service(state: &State<'_, Option<Arc<TaskService>>>) -> AppResult<Arc<TaskService>> {
    state
        .as_ref()
        .cloned()
        .ok_or_else(|| AppError::new("TASK_STORE_UNAVAILABLE", "任务数据库不可用"))
}

fn emit_new_events(
    app: &AppHandle,
    service: &TaskService,
    task_id: &str,
    previous_count: usize,
) -> AppResult<()> {
    let events = service.events(task_id).map_err(AppError::from)?;
    for event in events.into_iter().skip(previous_count) {
        let _ = app.emit_to(WORKBENCH_LABEL, "task-event-v1", TaskEventView::from(event));
    }
    Ok(())
}

#[tauri::command]
pub fn task_create_from_message(
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, Option<Arc<TaskService>>>,
    session_id: String,
    message_id: String,
    module_version: String,
    project_id: Option<String>,
    mode: Option<String>,
) -> AppResult<TaskMutationView> {
    ensure_workbench(&window)?;
    ensure_main_session(&session_id)?;
    let service = service(&state)?;
    let (task, created) = service
        .create_or_get(EscalationInput {
            session_id,
            message_id,
            module_version,
            project_id,
            mode: mode.unwrap_or_else(|| "workbench".into()),
        })
        .map_err(AppError::from)?;
    if created {
        emit_new_events(&app, &service, &task.task_id, 0)?;
    }
    Ok(TaskMutationView {
        task: task.into(),
        created,
    })
}

#[tauri::command]
pub fn task_get(
    window: WebviewWindow,
    state: State<'_, Option<Arc<TaskService>>>,
    task_id: String,
) -> AppResult<TaskView> {
    ensure_workbench(&window)?;
    let task = service(&state)?.get(&task_id).map_err(AppError::from)?;
    ensure_main_task(&task)?;
    Ok(task.into())
}

#[tauri::command]
pub fn task_list(
    window: WebviewWindow,
    state: State<'_, Option<Arc<TaskService>>>,
    session_id: String,
) -> AppResult<Vec<TaskView>> {
    ensure_workbench(&window)?;
    ensure_main_session(&session_id)?;
    Ok(service(&state)?
        .list_by_session(&session_id)
        .map_err(AppError::from)?
        .into_iter()
        .map(TaskView::from)
        .collect())
}

#[tauri::command]
pub fn task_events(
    window: WebviewWindow,
    state: State<'_, Option<Arc<TaskService>>>,
    task_id: String,
) -> AppResult<Vec<TaskEventView>> {
    ensure_workbench(&window)?;
    let service = service(&state)?;
    ensure_main_task(&service.get(&task_id).map_err(AppError::from)?)?;
    Ok(service
        .events(&task_id)
        .map_err(AppError::from)?
        .into_iter()
        .map(TaskEventView::from)
        .collect())
}

#[tauri::command]
pub async fn task_generate_plan(
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, Option<Arc<TaskService>>>,
    history: State<'_, Option<ChatHistory>>,
    settings: State<'_, ModelSettings>,
    mcp: State<'_, Option<Arc<McpRuntime>>>,
    task_id: String,
) -> AppResult<ExecutionPlan> {
    ensure_workbench(&window)?;
    let service = service(&state)?;
    let task = service.get(&task_id).map_err(AppError::from)?;
    ensure_main_task(&task)?;
    let history = history.as_ref().ok_or_else(|| {
        AppError::new("CHAT_HISTORY_UNAVAILABLE", "聊天历史暂时不可用")
    })?;
    let loaded = history
        .load_session(MAIN_SESSION)
        .map_err(AppError::from)?;
    let source = loaded
        .messages
        .iter()
        .find(|message| {
            message.role == "user"
                && message.client_message_id.as_deref()
                    == Some(task.source_client_message_id.as_str())
        })
        .ok_or_else(|| {
            AppError::new("TASK_SOURCE_MESSAGE_NOT_FOUND", "找不到任务来源消息")
        })?;

    let runtime = mcp.as_ref().ok_or_else(|| {
        AppError::new("MCP_UNAVAILABLE", "MCP 运行时不可用")
    })?;
    let mut catalog = Vec::new();
    for server in runtime.list_servers().into_iter().filter(|server| server.enabled) {
        let tools = runtime
            .list_tools(&server.id)
            .await
            .map_err(|error| AppError::new(error.code, error.message))?;
        for tool in tools {
            catalog.push(ToolBinding {
                server_id: server.id.clone(),
                name: tool.name,
                safety: match tool.safety {
                    crate::connector::mcp::ToolSafety::ReadOnly => "readOnly".into(),
                    crate::connector::mcp::ToolSafety::Write => "write".into(),
                },
                input_schema: tool.input_schema,
            });
        }
    }
    if catalog.is_empty() {
        return Err(AppError::new(
            "MCP_TOOL_CATALOG_EMPTY",
            "没有已启用的 MCP 工具，无法生成可执行计划",
        ));
    }
    let catalog_json = serde_json::to_string(&catalog)
        .map_err(|_| AppError::new("PLAN_INVALID", "工具目录格式无效"))?;
    let config = settings.config_snapshot()?;
    let key = settings.key()?;
    let client = ModelClient::new()?;
    let mut raw = String::new();
    client
        .stream_chat(
            &config,
            key.as_deref(),
            vec![
                ModelMessage::system(PLAN_SYSTEM_PROMPT),
                ModelMessage::user(format!(
                    "可用工具目录（只能使用其中 serverId/tool/safety）：\n{catalog_json}\n\n用户请求：\n{}",
                    source.text
                )),
            ],
            Some(1200),
            |event| {
                if let StreamEvent::Delta(delta) = event {
                    raw.push_str(&delta);
                }
            },
        )
        .await?;
    let plan = parse_model_plan(&task, &raw, &catalog).map_err(|_| {
        AppError::new("PLAN_INVALID", "模型没有返回有效的执行计划")
    })?;
    let previous_count = service.events(&task_id).map_err(AppError::from)?.len();
    service
        .record_plan(&task_id, &plan)
        .map_err(AppError::from)?;
    emit_new_events(&app, &service, &task_id, previous_count)?;
    Ok(plan)
}

fn content_preview(text: &str) -> String {
    text.chars().take(2000).collect()
}

#[tauri::command]
pub async fn task_execute_readonly(
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, Option<Arc<TaskService>>>,
    mcp: State<'_, Option<Arc<McpRuntime>>>,
    task_id: String,
) -> AppResult<ReadOnlyExecutionView> {
    ensure_workbench(&window)?;
    let service = service(&state)?;
    let task = service.get(&task_id).map_err(AppError::from)?;
    ensure_main_task(&task)?;
    if task.status.as_str() != "QUEUED" {
        return Err(AppError::new(
            "TASK_INVALID_TRANSITION",
            "只有已排队任务可以执行只读步骤",
        ));
    }
    let plan = service
        .latest_plan(&task_id)
        .map_err(AppError::from)?
        .ok_or_else(|| AppError::new("TASK_PLAN_MISSING", "任务还没有执行计划"))?;
    let runtime = mcp.as_ref().ok_or_else(|| {
        AppError::new("MCP_UNAVAILABLE", "MCP 运行时不可用")
    })?;
    let previous_count = service.events(&task_id).map_err(AppError::from)?.len();
    service
        .transition(&task_id, TaskStatus::Running, None)
        .map_err(AppError::from)?;

    let mut results = Vec::new();
    let mut has_write = false;
    for step in &plan.steps {
        if service
            .get(&task_id)
            .map(|current| current.status == TaskStatus::Cancelling)
            .unwrap_or(false)
        {
            let cancelled = service
                .confirm_cancelled(&task_id, true)
                .map_err(AppError::from)?;
            emit_new_events(&app, &service, &task_id, previous_count)?;
            return Ok(ReadOnlyExecutionView {
                task: cancelled.into(),
                plan,
                results,
                waiting_approval: false,
                cancelled: true,
            });
        }
        if step.safety != "readOnly" {
            has_write = true;
            break;
        }
        let server_id = step.server_id.clone().ok_or_else(|| {
            AppError::new("PLAN_INVALID", "计划步骤缺少服务绑定")
        })?;
        let tool = step.tool.clone().ok_or_else(|| {
            AppError::new("PLAN_INVALID", "计划步骤缺少工具")
        })?;
        let arguments = step
            .arguments
            .as_ref()
            .and_then(serde_json::Value::as_object)
            .cloned()
            .unwrap_or_default();
        service
            .append_execution_event(
                &task_id,
                "TOOL_CALLED",
                serde_json::json!({
                    "stepId": step.step_id,
                    "serverId": server_id,
                    "tool": tool,
                }),
            )
            .map_err(AppError::from)?;
        match runtime.call_read_only(&server_id, &tool, arguments).await {
            Ok(output) => {
                service
                    .append_execution_event(
                        &task_id,
                        "TOOL_RESULT",
                        serde_json::json!({
                            "stepId": step.step_id,
                            "serverId": server_id,
                            "tool": tool,
                            "isError": output.is_error,
                            "contentChars": output.content_text.chars().count(),
                        }),
                    )
                    .map_err(AppError::from)?;
                service
                    .append_execution_event(
                        &task_id,
                        "PROGRESS",
                        serde_json::json!({
                            "stepId": step.step_id,
                            "completed": results.len() + 1,
                            "total": plan.steps.len(),
                        }),
                    )
                    .map_err(AppError::from)?;
                results.push(ReadOnlyStepResult {
                    step_id: step.step_id.clone(),
                    server_id,
                    tool,
                    is_error: output.is_error,
                    content_preview: content_preview(&output.content_text),
                });
            }
            Err(error) => {
                let _ = service.transition(&task_id, TaskStatus::Failed, None);
                let _ = emit_new_events(&app, &service, &task_id, previous_count);
                return Err(AppError::new(error.code, error.message));
            }
        }
    }

    let final_task = if has_write {
        service
            .transition(&task_id, TaskStatus::WaitingApproval, None)
            .map_err(AppError::from)?
    } else {
        service
            .transition(&task_id, TaskStatus::Succeeded, None)
            .map_err(AppError::from)?
    };
    emit_new_events(&app, &service, &task_id, previous_count)?;
    Ok(ReadOnlyExecutionView {
        task: final_task.into(),
        plan,
        results,
        waiting_approval: has_write,
        cancelled: false,
    })
}

#[tauri::command]
pub fn task_start_preflight(
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, Option<Arc<TaskService>>>,
    task_id: String,
) -> AppResult<TaskView> {
    ensure_workbench(&window)?;
    let service = service(&state)?;
    ensure_main_task(&service.get(&task_id).map_err(AppError::from)?)?;
    let previous_count = service.events(&task_id).map_err(AppError::from)?.len();
    let task = service.start_preflight(&task_id).map_err(AppError::from)?;
    emit_new_events(&app, &service, &task_id, previous_count)?;
    Ok(task.into())
}

#[tauri::command]
pub fn task_request_cancel(
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, Option<Arc<TaskService>>>,
    task_id: String,
) -> AppResult<TaskView> {
    ensure_workbench(&window)?;
    let service = service(&state)?;
    ensure_main_task(&service.get(&task_id).map_err(AppError::from)?)?;
    let previous_count = service.events(&task_id).map_err(AppError::from)?.len();
    let task = service.request_cancel(&task_id).map_err(AppError::from)?;
    emit_new_events(&app, &service, &task_id, previous_count)?;
    Ok(task.into())
}

#[tauri::command]
pub fn task_retry(
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, Option<Arc<TaskService>>>,
    task_id: String,
) -> AppResult<TaskView> {
    ensure_workbench(&window)?;
    let service = service(&state)?;
    ensure_main_task(&service.get(&task_id).map_err(AppError::from)?)?;
    let previous_count = service.events(&task_id).map_err(AppError::from)?.len();
    let task = service.retry(&task_id).map_err(AppError::from)?;
    emit_new_events(&app, &service, &task_id, previous_count)?;
    Ok(task.into())
}
