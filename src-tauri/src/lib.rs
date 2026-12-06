use std::sync::Mutex;
use std::time::Duration;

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

pub fn run() {
    tauri::Builder::default()
        .plugin(single_instance::plugin())
        .manage(Mutex::new(app_state::ShellState::default()))
        .manage(model::ModelSettings::new())
        .manage(chat::ChatState::default())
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
            chat::commands::cancel_chat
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
                    if let Some(companion) = window
                        .app_handle()
                        .get_webview_window(window::WINDOW_LABEL)
                    {
                        let _ = window::hide(&companion);
                    } else {
                        let _ = window.hide();
                    }
                    let _ = tray::refresh(window.app_handle());
                }
                WindowEvent::ScaleFactorChanged { .. } => {
                    if let Some(companion) = window
                        .app_handle()
                        .get_webview_window(window::WINDOW_LABEL)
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
