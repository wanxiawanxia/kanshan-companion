use std::sync::Arc;

use tauri::{State, WebviewWindow};

use crate::error::{AppError, AppResult};
use crate::window::WORKBENCH_LABEL;

use crate::task_core::operations::{
    get_operation, list_operations_for_task, OperationState,
};
use crate::task_core::repository::TaskRecord;
use crate::task_core::status::TaskStatus;
use crate::task_core::TaskService;

use super::{
    McpError, McpRuntime, ServerStatus, ToolCallOutput, ToolView, WriteOutcome, WritePreview,
};

fn ensure_workbench(window: &WebviewWindow) -> AppResult<()> {
    if window.label() != WORKBENCH_LABEL {
        return Err(AppError::new("WINDOW_SCOPE", "MCP 命令只允许工作台调用"));
    }
    Ok(())
}

fn runtime(state: &State<'_, Option<Arc<McpRuntime>>>) -> AppResult<Arc<McpRuntime>> {
    state
        .as_ref()
        .cloned()
        .ok_or_else(|| AppError::new("MCP_UNAVAILABLE", "MCP 配置不可用"))
}

fn mcp_result<T>(result: Result<T, McpError>) -> AppResult<T> {
    result.map_err(|error| AppError::new(error.code, error.message))
}

fn tasks(
    state: &State<'_, Option<Arc<TaskService>>>,
) -> AppResult<Arc<TaskService>> {
    state
        .as_ref()
        .cloned()
        .ok_or_else(|| AppError::new("TASK_STORE_UNAVAILABLE", "任务存储不可用"))
}

fn plan_write_step(
    service: &TaskService,
    task_id: &str,
    server_id: &str,
    tool: &str,
) -> AppResult<crate::task_core::planner::ExecutionPlan> {
    let plan = service
        .latest_plan(task_id)
        .map_err(AppError::from)?
        .ok_or_else(|| AppError::new("TASK_PLAN_MISSING", "任务还没有执行计划"))?;
    let matched = plan.steps.iter().any(|step| {
        step.safety == "write"
            && step.server_id.as_deref() == Some(server_id)
            && step.tool.as_deref() == Some(tool)
    });
    if !matched {
        return Err(AppError::new(
            "PLAN_WRITE_STEP_NOT_FOUND",
            "写操作不在当前任务的计划中",
        ));
    }
    Ok(plan)
}

fn finish_writes_if_ready(
    service: &TaskService,
    task: &TaskRecord,
    plan: &crate::task_core::planner::ExecutionPlan,
) -> AppResult<TaskRecord> {
    let write_steps: Vec<_> = plan
        .steps
        .iter()
        .filter(|step| step.safety == "write")
        .collect();
    let operations = list_operations_for_task(service.database(), &task.task_id)
        .map_err(AppError::from)?;
    let completed = operations
        .iter()
        .filter(|operation| {
            operation.attempt_id == task.attempt_id
                && operation.state == OperationState::Done
                && write_steps.iter().any(|step| {
                    step.server_id.as_deref() == operation.server_id.as_deref()
                        && step.tool.as_deref() == Some(operation.tool_name.as_str())
                })
        })
        .count();
    if completed < write_steps.len() {
        return Ok(task.clone());
    }
    service
        .transition(&task.task_id, TaskStatus::Running, None)
        .map_err(AppError::from)?;
    service
        .transition(&task.task_id, TaskStatus::Succeeded, None)
        .map_err(AppError::from)
}

#[tauri::command]
pub fn mcp_list_servers(
    window: WebviewWindow,
    state: State<'_, Option<Arc<McpRuntime>>>,
) -> AppResult<Vec<ServerStatus>> {
    ensure_workbench(&window)?;
    Ok(runtime(&state)?.list_servers())
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpServerConfigView {
    pub id: String,
    pub name: String,
    pub enabled: bool,
    pub allowed_tools: Vec<String>,
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpConfigInfoView {
    pub path: Option<String>,
    pub servers: Vec<McpServerConfigView>,
}

#[tauri::command]
pub fn mcp_config_info(
    window: WebviewWindow,
    state: State<'_, Option<Arc<McpRuntime>>>,
) -> AppResult<McpConfigInfoView> {
    ensure_workbench(&window)?;
    let runtime = runtime(&state)?;
    Ok(McpConfigInfoView {
        path: runtime
            .config_path()
            .map(|path| path.to_string_lossy().to_string()),
        servers: runtime
            .server_configs()
            .into_iter()
            .map(|server| McpServerConfigView {
                id: server.id,
                name: server.name,
                enabled: server.enabled,
                allowed_tools: server.allowed_tools,
            })
            .collect(),
    })
}

#[tauri::command]
pub async fn mcp_set_allowed_tools(
    window: WebviewWindow,
    state: State<'_, Option<Arc<McpRuntime>>>,
    server_id: String,
    tools: Vec<String>,
) -> AppResult<()> {
    ensure_workbench(&window)?;
    mcp_result(runtime(&state)?.set_allowed_tools(&server_id, tools).await)
}

#[tauri::command]
pub async fn mcp_enable(
    window: WebviewWindow,
    state: State<'_, Option<Arc<McpRuntime>>>,
    server_id: String,
) -> AppResult<()> {
    ensure_workbench(&window)?;
    mcp_result(runtime(&state)?.enable(&server_id).await)
}

#[tauri::command]
pub async fn mcp_disable(
    window: WebviewWindow,
    state: State<'_, Option<Arc<McpRuntime>>>,
    server_id: String,
) -> AppResult<()> {
    ensure_workbench(&window)?;
    mcp_result(runtime(&state)?.disable(&server_id).await)
}

#[tauri::command]
pub async fn mcp_list_tools(
    window: WebviewWindow,
    state: State<'_, Option<Arc<McpRuntime>>>,
    server_id: String,
) -> AppResult<Vec<ToolView>> {
    ensure_workbench(&window)?;
    mcp_result(runtime(&state)?.list_tools(&server_id).await)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn mcp_prepare_write(
    window: WebviewWindow,
    state: State<'_, Option<Arc<McpRuntime>>>,
    tasks_state: State<'_, Option<Arc<TaskService>>>,
    task_id: String,
    attempt_id: String,
    server_id: String,
    tool: String,
    arguments: serde_json::Map<String, serde_json::Value>,
) -> AppResult<WritePreview> {
    ensure_workbench(&window)?;
    let task_service = tasks(&tasks_state)?;
    let task = task_service.get(&task_id).map_err(AppError::from)?;
    if task.status != TaskStatus::WaitingApproval {
        return Err(AppError::new(
            "TASK_INVALID_TRANSITION",
            "任务当前不在写审批状态",
        ));
    }
    task_service
        .latest_plan(&task_id)
        .map_err(AppError::from)?
        .ok_or_else(|| AppError::new("TASK_PLAN_MISSING", "任务还没有执行计划"))?;
    crate::connector::mcp::commands::plan_write_step(
        task_service.as_ref(),
        &task_id,
        &server_id,
        &tool,
    )?;
    mcp_result(
        runtime(&state)?
            .prepare_write(
                task_service.as_ref(),
                &task_id,
                &attempt_id,
                &server_id,
                &tool,
                arguments,
            )
            .await,
    )
}

#[tauri::command]
pub async fn mcp_confirm_write(
    window: WebviewWindow,
    state: State<'_, Option<Arc<McpRuntime>>>,
    tasks_state: State<'_, Option<Arc<TaskService>>>,
    operation_id: String,
    arguments: serde_json::Map<String, serde_json::Value>,
) -> AppResult<WriteOutcome> {
    ensure_workbench(&window)?;
    let task_service = tasks(&tasks_state)?;
    let operation = get_operation(task_service.database(), &operation_id)
        .map_err(AppError::from)?;
    let task = task_service.get(&operation.task_id).map_err(AppError::from)?;
    if task.status != TaskStatus::WaitingApproval {
        return Err(AppError::new(
            "TASK_INVALID_TRANSITION",
            "任务当前不在写审批状态",
        ));
    }
    let plan = task_service
        .latest_plan(&operation.task_id)
        .map_err(AppError::from)?
        .ok_or_else(|| AppError::new("TASK_PLAN_MISSING", "任务还没有执行计划"))?;
    let outcome = runtime(&state)?
        .confirm_write(task_service.as_ref(), &operation_id, arguments)
        .await;
    match outcome {
        Ok(outcome) => {
            finish_writes_if_ready(task_service.as_ref(), &task, &plan)?;
            Ok(outcome)
        }
        Err(error) => {
            if error.code == "OUTCOME_UNKNOWN" {
                let _ = task_service.transition(
                    &task.task_id,
                    TaskStatus::Interrupted,
                    None,
                );
            }
            Err(AppError::new(error.code, error.message))
        }
    }
}

#[tauri::command]
pub fn mcp_cancel_write(
    window: WebviewWindow,
    state: State<'_, Option<Arc<McpRuntime>>>,
    tasks_state: State<'_, Option<Arc<TaskService>>>,
    operation_id: String,
) -> AppResult<()> {
    ensure_workbench(&window)?;
    let task_service = tasks(&tasks_state)?;
    mcp_result(runtime(&state)?.cancel_write(task_service.as_ref(), &operation_id))
}

#[tauri::command]
pub async fn mcp_prepare_restore(
    window: WebviewWindow,
    state: State<'_, Option<Arc<McpRuntime>>>,
    tasks_state: State<'_, Option<Arc<TaskService>>>,
    operation_id: String,
) -> AppResult<WritePreview> {
    ensure_workbench(&window)?;
    let task_service = tasks(&tasks_state)?;
    mcp_result(
        runtime(&state)?
            .prepare_restore(task_service.as_ref(), &operation_id)
            .await,
    )
}

#[tauri::command]
pub async fn mcp_confirm_restore(
    window: WebviewWindow,
    state: State<'_, Option<Arc<McpRuntime>>>,
    tasks_state: State<'_, Option<Arc<TaskService>>>,
    operation_id: String,
) -> AppResult<WriteOutcome> {
    ensure_workbench(&window)?;
    let task_service = tasks(&tasks_state)?;
    mcp_result(
        runtime(&state)?
            .confirm_restore(task_service.as_ref(), &operation_id)
            .await,
    )
}

#[tauri::command]
pub fn mcp_cancel_restore(
    window: WebviewWindow,
    state: State<'_, Option<Arc<McpRuntime>>>,
    tasks_state: State<'_, Option<Arc<TaskService>>>,
    operation_id: String,
) -> AppResult<()> {
    ensure_workbench(&window)?;
    let task_service = tasks(&tasks_state)?;
    mcp_result(runtime(&state)?.cancel_restore(task_service.as_ref(), &operation_id))
}

#[tauri::command]
pub async fn mcp_call_read_only(
    window: WebviewWindow,
    state: State<'_, Option<Arc<McpRuntime>>>,
    server_id: String,
    tool: String,
    arguments: serde_json::Map<String, serde_json::Value>,
) -> AppResult<ToolCallOutput> {
    ensure_workbench(&window)?;
    mcp_result(
        runtime(&state)?
            .call_read_only(&server_id, &tool, arguments)
            .await,
    )
}
