use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};

use crate::error::{AppError, AppResult};
use crate::model::{
    ModelClient, ModelConfig, ModelMessage, ModelSettings, StreamEvent, SYSTEM_PROMPT,
};
use crate::window::{BUBBLE_LABEL, WORKBENCH_LABEL};

use super::history::ChatHistory;
use super::protocol::{ChatMessage, ChatMessageEvent, ChatSnapshot, ChatStatusEvent, MAIN_SESSION};
use super::state::{ChatState, StartResult, StartedExchange};

fn ensure_chat_window(window: &WebviewWindow) -> AppResult<()> {
    let label = window.label();
    if label != BUBBLE_LABEL && label != WORKBENCH_LABEL {
        return Err(AppError::new(
            "WINDOW_SCOPE",
            "该命令只允许轻聊或工作台调用",
        ));
    }
    Ok(())
}

fn require_history(state: &State<'_, Option<ChatHistory>>) -> AppResult<ChatHistory> {
    state
        .as_ref()
        .cloned()
        .ok_or_else(|| AppError::new("CHAT_HISTORY_UNAVAILABLE", "聊天历史暂时不可用"))
}

fn ensure_workbench(window: &WebviewWindow) -> AppResult<()> {
    if window.label() != WORKBENCH_LABEL {
        return Err(AppError::new("WINDOW_SCOPE", "该命令只允许工作台调用"));
    }
    Ok(())
}

fn ensure_active_session(state: &ChatState, session_id: &str) -> AppResult<()> {
    if state.session_id()? != session_id {
        return Err(AppError::new("CHAT_SESSION_CHANGED", "当前会话已切换，请重试"));
    }
    Ok(())
}

fn now_millis() -> String {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_millis().to_string())
        .unwrap_or_default()
}

fn emit_message(app: &AppHandle, seq: u64, message: ChatMessage) {
    let _ = app.emit(
        "chat-message-v1",
        ChatMessageEvent {
            session_id: MAIN_SESSION.to_string(),
            seq,
            message,
        },
    );
}

fn emit_status(
    app: &AppHandle,
    status: &str,
    message_id: Option<String>,
    error_code: Option<String>,
) {
    let _ = app.emit(
        "chat-status-v1",
        ChatStatusEvent {
            session_id: MAIN_SESSION.to_string(),
            status: status.to_string(),
            message_id,
            error_code,
        },
    );
}

#[tauri::command]
pub fn get_chat_snapshot(
    window: WebviewWindow,
    state: State<'_, ChatState>,
    settings: State<'_, ModelSettings>,
    history: State<'_, Option<ChatHistory>>,
    session_id: Option<String>,
) -> AppResult<ChatSnapshot> {
    ensure_chat_window(&window)?;
    let history = require_history(&history)?;
    if let Some(session_id) = session_id {
        if state.session_id()? != session_id {
            let loaded = history.load_session(&session_id)?;
            state.switch_session(
                &session_id,
                loaded.messages,
                loaded.last_seq.saturating_add(1),
            )?;
        }
    }
    Ok(ChatSnapshot {
        session_id: state.session_id()?,
        messages: state.snapshot()?,
        model: settings.view()?,
        seq: state.last_seq()?,
    })
}

#[tauri::command]
pub fn send_message(
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, ChatState>,
    settings: State<'_, ModelSettings>,
    history: State<'_, Option<ChatHistory>>,
    session_id: String,
    client_message_id: String,
    text: String,
    context: Option<String>,
) -> AppResult<ChatMessage> {
    ensure_chat_window(&window)?;
    ensure_active_session(&state, &session_id)?;
    let history = require_history(&history)?;
    if let Some(existing) = state.find_user(&client_message_id)? {
        return Ok(existing);
    }

    let config = settings.config_snapshot()?;
    if !config.is_configured() {
        return Err(AppError::new("MODEL_NOT_CONFIGURED", "尚未配置模型服务"));
    }
    let key = settings.key()?;

    let started = match state.start_exchange(&client_message_id, &text)? {
        StartResult::Existing(existing) => return Ok(existing),
        StartResult::Started(started) => started,
    };
    if let Err(error) = history.save_message(&started.user, started.user_seq) {
        let _ = state.finish(
            started.generation,
            &started.assistant.message_id,
            "error",
            Some(error.code.clone()),
        );
        return Err(error);
    }
    emit_message(&app, started.user_seq, started.user.clone());
    emit_message(&app, started.assistant_seq, started.assistant.clone());
    emit_status(
        &app,
        "thinking",
        Some(started.assistant.message_id.clone()),
        None,
    );

    let user = started.user.clone();
    spawn_model_stream(app, config, key, started, context, history);
    Ok(user)
}

fn spawn_model_stream(
    app: AppHandle,
    config: ModelConfig,
    key: Option<String>,
    started: StartedExchange,
    context: Option<String>,
    history: ChatHistory,
) {
    let assistant_id = started.assistant.message_id.clone();
    let generation = started.generation;
    let mut cancel = started.cancel;
    let mut messages = vec![ModelMessage::system(SYSTEM_PROMPT)];
    if let Some(context) = context.filter(|value| !value.trim().is_empty()) {
        messages.push(ModelMessage::system(format!(
            "可用经验（只能依据以下原文回答，不得编造来源、作者或链接）：\n{context}"
        )));
    }
    messages.extend(started.history.into_iter().map(|message| ModelMessage {
        role: message.role,
        content: message.text,
    }));

    tauri::async_runtime::spawn(async move {
        let app_handle = app.clone();
        let state = app_handle.state::<ChatState>();
        let client = match ModelClient::new() {
            Ok(client) => client,
            Err(error) => {
                finish_stream(
                    &app_handle,
                    &state,
                    &history,
                    generation,
                    &assistant_id,
                    "error",
                    Some(error.code),
                );
                return;
            }
        };

        let mut first_delta = true;
        let result = tokio::select! {
            result = client.stream_chat(
                &config,
                key.as_deref(),
                messages,
                None,
                |event| {
                    if let StreamEvent::Delta(delta) = event {
                        if first_delta {
                            first_delta = false;
                            emit_status(
                                &app_handle,
                                "streaming",
                                Some(assistant_id.clone()),
                                None,
                            );
                        }
                        if let Ok(Some((message, seq))) = state.append_delta(
                            generation,
                            &assistant_id,
                            &delta,
                        ) {
                            emit_message(&app_handle, seq, message);
                        }
                    }
                },
            ) => result,
            _ = cancel.changed() => Err(AppError::new("MODEL_CANCELED", "已取消")),
        };

        let (status, error_code) = match &result {
            Ok(()) => ("done", None),
            Err(error) if error.code == "MODEL_CANCELED" => ("cancelled", None),
            Err(error) => ("error", Some(error.code.clone())),
        };
        finish_stream(
            &app_handle,
            &state,
            &history,
            generation,
            &assistant_id,
            status,
            error_code,
        );
    });
}

fn finish_stream(
    app: &AppHandle,
    state: &ChatState,
    history: &ChatHistory,
    generation: u64,
    assistant_id: &str,
    status: &str,
    error_code: Option<String>,
) {
    if let Ok(Some((message, seq))) =
        state.finish(generation, assistant_id, status, error_code.clone())
    {
        if let Err(error) = history.save_message(&message, seq) {
            tracing::warn!(code = error.code, "assistant message was not persisted");
        }
        emit_message(app, seq, message);
        emit_status(app, status, Some(assistant_id.to_string()), error_code);
    }
}

#[tauri::command]
pub fn clear_chat_history(
    window: WebviewWindow,
    state: State<'_, ChatState>,
    history: State<'_, Option<ChatHistory>>,
    session_id: String,
) -> AppResult<()> {
    ensure_workbench(&window)?;
    ensure_active_session(&state, &session_id)?;
    let history = require_history(&history)?;
    history.clear_session(&session_id)?;
    state.clear()?;
    Ok(())
}

#[tauri::command]
pub fn list_chat_sessions(
    window: WebviewWindow,
    history: State<'_, Option<ChatHistory>>,
) -> AppResult<Vec<super::history::ChatSessionRecord>> {
    ensure_workbench(&window)?;
    require_history(&history)?.list_sessions()
}

#[tauri::command]
pub fn create_chat_session(
    window: WebviewWindow,
    state: State<'_, ChatState>,
    history: State<'_, Option<ChatHistory>>,
    session_id: String,
) -> AppResult<()> {
    ensure_workbench(&window)?;
    let valid = !session_id.is_empty()
        && session_id.len() <= 80
        && session_id
            .chars()
            .all(|ch| ch.is_ascii_lowercase() || ch.is_ascii_digit() || ch == '-');
    if !valid {
        return Err(AppError::new("INVALID_MESSAGE", "会话标识无效"));
    }
    let history = require_history(&history)?;
    history.ensure_session(&session_id, &now_millis())?;
    state.switch_session(&session_id, Vec::new(), 1)?;
    Ok(())
}

#[tauri::command]
pub fn switch_chat_session(
    window: WebviewWindow,
    state: State<'_, ChatState>,
    history: State<'_, Option<ChatHistory>>,
    session_id: String,
) -> AppResult<()> {
    ensure_workbench(&window)?;
    let history = require_history(&history)?;
    let loaded = history.load_session(&session_id)?;
    state.switch_session(&session_id, loaded.messages, loaded.last_seq.saturating_add(1))?;
    Ok(())
}

#[tauri::command]
pub fn delete_chat_session(
    window: WebviewWindow,
    state: State<'_, ChatState>,
    history: State<'_, Option<ChatHistory>>,
    session_id: String,
) -> AppResult<()> {
    ensure_workbench(&window)?;
    if session_id == MAIN_SESSION {
        return Err(AppError::new("INVALID_MESSAGE", "不能删除主会话"));
    }
    let history = require_history(&history)?;
    history.delete_session(&session_id)?;
    if state.session_id()? == session_id {
        let main = history.load_session(MAIN_SESSION)?;
        state.switch_session(
            MAIN_SESSION,
            main.messages,
            main.last_seq.saturating_add(1),
        )?;
    }
    Ok(())
}

#[tauri::command]
pub fn cancel_chat(
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, ChatState>,
    history: State<'_, Option<ChatHistory>>,
    session_id: String,
    message_id: String,
) -> AppResult<()> {
    ensure_chat_window(&window)?;
    ensure_active_session(&state, &session_id)?;
    let history = require_history(&history)?;
    let (message, seq) = state.cancel(&message_id)?;
    if let Err(error) = history.save_message(&message, seq) {
        tracing::warn!(code = error.code, "cancelled message was not persisted");
    }
    emit_message(&app, seq, message);
    emit_status(&app, "cancelled", Some(message_id), None);
    Ok(())
}
