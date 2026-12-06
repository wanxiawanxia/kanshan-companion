use std::sync::Arc;

use tauri::{State, WebviewWindow};

use crate::error::{AppError, AppResult};
use crate::window::WORKBENCH_LABEL;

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

#[tauri::command]
pub fn mcp_list_servers(
    window: WebviewWindow,
    state: State<'_, Option<Arc<McpRuntime>>>,
) -> AppResult<Vec<ServerStatus>> {
    ensure_workbench(&window)?;
    Ok(runtime(&state)?.list_servers())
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
    mcp_result(
        runtime(&state)?
            .confirm_write(task_service.as_ref(), &operation_id, arguments)
            .await,
    )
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
