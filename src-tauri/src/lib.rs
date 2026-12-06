use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use tauri::{Manager, WindowEvent};

pub mod connector;

mod app_state;
mod chat;
mod commands;
mod error;
mod geometry;
mod model;
mod single_instance;
pub mod task_core;
mod tray;
mod window;
mod zhihu;
mod zhihu_oauth;

pub fn run() {
    let (task_service, chat_history, chat_state) = match task_core::TaskDatabase::open_default() {
        Ok(db) => {
            let db = Arc::new(db);
            let service = Arc::new(task_core::TaskService::new(Arc::clone(&db)));
            if let Err(error) = service.recover_after_restart() {
                tracing::warn!(code = error.code(), "task recovery failed");
            }
            let recovery_now = format!(
                "unix-ms:{:020}",
                SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .map(|duration| duration.as_millis())
                    .unwrap_or(0)
            );
            if let Err(error) =
                task_core::operations::recover_executing_operations(&db, &recovery_now)
            {
                tracing::warn!(code = error.code(), "operation recovery failed");
            }
            let history = chat::ChatHistory::new(Arc::clone(&db));
            match history.load_session(chat::MAIN_SESSION) {
                Ok(loaded) => (
                    Some(service),
                    Some(history),
                    chat::ChatState::restore(loaded.messages, loaded.last_seq.saturating_add(1)),
                ),
                Err(error) => {
                    tracing::error!(code = error.code, "chat history unavailable");
                    (Some(service), None, chat::ChatState::default())
                }
            }
        }
        Err(error) => {
            tracing::error!(code = error.code(), "task database unavailable");
            (None, None, chat::ChatState::default())
        }
    };

    let mcp_runtime = match connector::mcp::McpRuntime::load_default() {
        Ok(runtime) => Some(Arc::new(runtime)),
        Err(error) => {
            tracing::warn!(code = error.code, "MCP runtime unavailable");
            None
        }
    };

    tauri::Builder::default()
        .plugin(single_instance::plugin())
        .manage(Mutex::new(app_state::ShellState::default()))
        .manage(model::ModelSettings::new())
        .manage(chat_state)
        .manage(chat_history)
        .manage(task_service)
        .manage(mcp_runtime)
        .invoke_handler(tauri::generate_handler![
            commands::shell_get_state,
            commands::open_bubble,
            commands::hide_bubble,
            commands::open_workbench,
            commands::open_external,
            model::commands::get_model_config,
            model::commands::save_model_config,
            model::commands::clear_model_api_key,
            model::commands::test_model_connection,
            chat::commands::get_chat_snapshot,
            chat::commands::send_message,
            chat::commands::cancel_chat,
            chat::commands::clear_chat_history,
            chat::commands::list_chat_sessions,
            chat::commands::create_chat_session,
            chat::commands::switch_chat_session,
            chat::commands::delete_chat_session,
            task_core::commands::task_create_from_message,
            task_core::commands::task_get,
            task_core::commands::task_list,
            task_core::commands::task_events,
            task_core::commands::task_generate_plan,
            task_core::commands::task_execute_readonly,
            task_core::commands::task_start_preflight,
            task_core::commands::task_request_cancel,
            task_core::commands::task_retry,
            connector::mcp::commands::mcp_list_servers,
            connector::mcp::commands::mcp_config_info,
            connector::mcp::commands::mcp_set_allowed_tools,
            connector::mcp::commands::mcp_enable,
            connector::mcp::commands::mcp_disable,
            connector::mcp::commands::mcp_list_tools,
            connector::mcp::commands::mcp_call_read_only,
            connector::mcp::commands::mcp_prepare_write,
            connector::mcp::commands::mcp_confirm_write,
            connector::mcp::commands::mcp_cancel_write,
            connector::mcp::commands::mcp_prepare_restore,
            connector::mcp::commands::mcp_confirm_restore,
            connector::mcp::commands::mcp_cancel_restore,
            zhihu::get_zhihu_config,
            zhihu::save_zhihu_access_secret,
            zhihu::clear_zhihu_access_secret,
            zhihu::zhihu_search,
            zhihu::zhihu_quota,
            zhihu_oauth::zhihu_oauth_status,
            zhihu_oauth::save_zhihu_oauth_app,
            zhihu_oauth::clear_zhihu_oauth_app,
            zhihu_oauth::zhihu_oauth_begin,
            zhihu_oauth::zhihu_oauth_complete,
            zhihu_oauth::zhihu_oauth_logout
        ])
        .setup(|app| {
            if let Some(companion) = app.get_webview_window(window::WINDOW_LABEL) {
                window::setup(&companion)?;
            }
            tray::create(app.handle())?;

            let handle = app.handle().clone();
            std::thread::spawn(move || {
                let mut last_seen = window::move_sequence();
                loop {
                    std::thread::sleep(Duration::from_secs(1));
                    let current = window::move_sequence();
                    if current != last_seen {
                        last_seen = current;
                        continue;
                    }
                    if let Some(companion) = handle.get_webview_window(window::WINDOW_LABEL) {
                        if companion.is_visible().unwrap_or(false) {
                            let _ = window::enforce_placement(&companion);
                        }
                    }
                }
            });

            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == window::BUBBLE_LABEL {
                match event {
                    WindowEvent::CloseRequested { api, .. } => {
                        api.prevent_close();
                        let _ = window.hide();
                    }
                    WindowEvent::Focused(false) => {
                        let _ = window.hide();
                    }
                    _ => {}
                }
                return;
            }
            if window.label() == window::WORKBENCH_LABEL {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
                return;
            }
            if window.label() != window::WINDOW_LABEL {
                return;
            }

            match event {
                WindowEvent::CloseRequested { api, .. } => {
                    api.prevent_close();
                    if let Some(companion) =
                        window.app_handle().get_webview_window(window::WINDOW_LABEL)
                    {
                        let _ = window::hide(&companion);
                    } else {
                        let _ = window.hide();
                    }
                    let _ = tray::refresh(window.app_handle());
                }
                WindowEvent::ScaleFactorChanged { .. } => {
                    if let Some(companion) =
                        window.app_handle().get_webview_window(window::WINDOW_LABEL)
                    {
                        let _ = window::reapply_after_scale(&companion);
                    }
                }
                WindowEvent::Moved(_) => {
                    // 拖动期间只记录活动；等停止移动后由 watchdog 统一夹紧，避免拖动抖动。
                    window::note_move();
                }
                _ => {}
            }
        })
        .run(tauri::generate_context!())
        .expect("failed to run Kanshan companion");
}
