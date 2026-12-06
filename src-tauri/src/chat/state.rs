use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use tokio::sync::watch;

use crate::error::{AppError, AppResult};

use super::protocol::{ChatMessage, MAIN_SESSION};

const MAX_TEXT_CHARS: usize = 8000;
const MAX_HISTORY: usize = 20;
const MAX_HISTORY_CHARS: usize = 4000;

struct ActiveStream {
    message_id: String,
    generation: u64,
    cancel: watch::Sender<bool>,
}

struct ChatInner {
    session_id: String,
    messages: Vec<ChatMessage>,
    next_seq: u64,
    next_generation: u64,
    active: Option<ActiveStream>,
}

pub struct ChatState {
    inner: Mutex<ChatInner>,
}

pub struct StartedExchange {
    pub user: ChatMessage,
    pub user_seq: u64,
    pub assistant: ChatMessage,
    pub assistant_seq: u64,
    pub generation: u64,
    pub cancel: watch::Receiver<bool>,
    pub history: Vec<ChatMessage>,
}

pub enum StartResult {
    Existing(ChatMessage),
    Started(StartedExchange),
}

impl Default for ChatState {
    fn default() -> Self {
        Self {
            inner: Mutex::new(ChatInner {
                session_id: MAIN_SESSION.to_string(),
                messages: Vec::new(),
                next_seq: 1,
                next_generation: 1,
                active: None,
            }),
        }
    }
}

fn lock_error() -> AppError {
    AppError::new("INTERNAL", "聊天状态暂时不可用")
}

fn now_millis() -> String {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis().to_string())
        .unwrap_or_default()
}

impl ChatState {
    pub fn restore(messages: Vec<ChatMessage>, next_seq: u64) -> Self {
        Self::restore_session(MAIN_SESSION, messages, next_seq)
    }

    pub fn restore_session(session_id: &str, messages: Vec<ChatMessage>, next_seq: u64) -> Self {
        Self {
            inner: Mutex::new(ChatInner {
                session_id: session_id.to_string(),
                messages,
                next_seq: next_seq.max(1),
                next_generation: 1,
                active: None,
            }),
        }
    }

    pub fn session_id(&self) -> AppResult<String> {
        Ok(self.lock()?.session_id.clone())
    }

    pub fn switch_session(
        &self,
        session_id: &str,
        messages: Vec<ChatMessage>,
        next_seq: u64,
    ) -> AppResult<()> {
        let mut inner = self.lock()?;
        if inner.active.is_some() {
            return Err(AppError::new("CHAT_BUSY", "回答进行中，暂时不能切换会话"));
        }
        inner.session_id = session_id.to_string();
        inner.messages = messages;
        inner.next_seq = next_seq.max(1);
        Ok(())
    }

    fn lock(&self) -> AppResult<std::sync::MutexGuard<'_, ChatInner>> {
        self.inner.lock().map_err(|_| lock_error())
    }

    pub fn clear(&self) -> AppResult<()> {
        let mut inner = self.lock()?;
        inner.messages.clear();
        inner.next_seq = 1;
        inner.active = None;
        Ok(())
    }

    pub fn snapshot(&self) -> AppResult<Vec<ChatMessage>> {
        Ok(self.lock()?.messages.clone())
    }

    pub fn last_seq(&self) -> AppResult<u64> {
        Ok(self.lock()?.next_seq.saturating_sub(1))
    }

    pub fn find_user(&self, client_message_id: &str) -> AppResult<Option<ChatMessage>> {
        Ok(self
            .lock()?
            .messages
            .iter()
            .find(|message| {
                message.role == "user"
                    && message.client_message_id.as_deref() == Some(client_message_id)
            })
            .cloned())
    }

    #[cfg(test)]
    pub fn is_busy(&self) -> AppResult<bool> {
        Ok(self.lock()?.active.is_some())
    }

    pub fn start_exchange(&self, client_message_id: &str, text: &str) -> AppResult<StartResult> {
        if client_message_id.trim().is_empty() {
            return Err(AppError::new("INVALID_MESSAGE", "消息标识不能为空"));
        }
        let text = text.trim();
        if text.is_empty() {
            return Err(AppError::new("INVALID_MESSAGE", "消息不能为空"));
        }
        if text.chars().count() > MAX_TEXT_CHARS {
            return Err(AppError::new("INVALID_MESSAGE", "消息过长"));
        }

        let mut inner = self.lock()?;
        if let Some(existing) = inner.messages.iter().find(|message| {
            message.role == "user"
                && message.client_message_id.as_deref() == Some(client_message_id)
        }) {
            return Ok(StartResult::Existing(existing.clone()));
        }
        if inner.active.is_some() {
            return Err(AppError::new("CHAT_BUSY", "上一条回答还在进行"));
        }

        let now = now_millis();
        let user = ChatMessage {
            message_id: format!("user-{client_message_id}"),
            session_id: inner.session_id.clone(),
            client_message_id: Some(client_message_id.to_string()),
            role: "user".to_string(),
            text: text.to_string(),
            status: "done".to_string(),
            error_code: None,
            created_at: now.clone(),
        };
        let user_seq = inner.next_seq;
        inner.next_seq += 1;
        inner.messages.push(user.clone());

        let generation = inner.next_generation;
        inner.next_generation += 1;
        let assistant = ChatMessage {
            message_id: format!("assistant-{now}-{generation}"),
            session_id: inner.session_id.clone(),
            client_message_id: None,
            role: "assistant".to_string(),
            text: String::new(),
            status: "streaming".to_string(),
            error_code: None,
            created_at: now,
        };
        let assistant_seq = inner.next_seq;
        inner.next_seq += 1;
        inner.messages.push(assistant.clone());

        let (cancel_tx, cancel_rx) = watch::channel(false);
        inner.active = Some(ActiveStream {
            message_id: assistant.message_id.clone(),
            generation,
            cancel: cancel_tx,
        });

        let mut history: Vec<ChatMessage> = inner
            .messages
            .iter()
            .filter(|message| !message.text.trim().is_empty())
            .filter(|message| message.role == "user" || message.role == "assistant")
            .cloned()
            .collect();
        if history.len() > MAX_HISTORY {
            history = history.split_off(history.len() - MAX_HISTORY);
        }
        for message in &mut history {
            if message.text.chars().count() > MAX_HISTORY_CHARS {
                message.text = message.text.chars().take(MAX_HISTORY_CHARS).collect();
            }
        }

        Ok(StartResult::Started(StartedExchange {
            user,
            user_seq,
            assistant,
            assistant_seq,
            generation,
            cancel: cancel_rx,
            history,
        }))
    }

    pub fn append_delta(
        &self,
        generation: u64,
        message_id: &str,
        delta: &str,
    ) -> AppResult<Option<(ChatMessage, u64)>> {
        let mut inner = self.lock()?;
        let active_matches = inner
            .active
            .as_ref()
            .map(|active| active.generation == generation && active.message_id == message_id)
            .unwrap_or(false);
        if !active_matches {
            return Ok(None);
        }
        let seq = inner.next_seq;
        inner.next_seq += 1;
        let Some(message) = inner
            .messages
            .iter_mut()
            .find(|message| message.message_id == message_id)
        else {
            return Ok(None);
        };
        message.text.push_str(delta);
        Ok(Some((message.clone(), seq)))
    }

    pub fn finish(
        &self,
        generation: u64,
        message_id: &str,
        status: &str,
        error_code: Option<String>,
    ) -> AppResult<Option<(ChatMessage, u64)>> {
        let mut inner = self.lock()?;
        let active_matches = inner
            .active
            .as_ref()
            .map(|active| active.generation == generation && active.message_id == message_id)
            .unwrap_or(false);
        if !active_matches {
            return Ok(None);
        }
        inner.active = None;
        let seq = inner.next_seq;
        inner.next_seq += 1;
        let Some(message) = inner
            .messages
            .iter_mut()
            .find(|message| message.message_id == message_id)
        else {
            return Ok(None);
        };
        message.status = status.to_string();
        message.error_code = error_code;
        Ok(Some((message.clone(), seq)))
    }

    pub fn cancel(&self, message_id: &str) -> AppResult<(ChatMessage, u64)> {
        let mut inner = self.lock()?;
        let sender = match inner.active.as_ref() {
            Some(active) if active.message_id == message_id => active.cancel.clone(),
            _ => return Err(AppError::new("INVALID_MESSAGE", "没有可取消的回答")),
        };
        let _ = sender.send(true);
        inner.active = None;
        let seq = inner.next_seq;
        inner.next_seq += 1;
        let Some(message) = inner
            .messages
            .iter_mut()
            .find(|message| message.message_id == message_id)
        else {
            return Err(AppError::new("INVALID_MESSAGE", "回答不存在"));
        };
        message.status = "cancelled".to_string();
        message.error_code = None;
        Ok((message.clone(), seq))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clear_resets_messages_and_sequence() {
        let state = ChatState::default();
        let StartResult::Started(started) =
            state.start_exchange("client-clear", "hello").unwrap()
        else {
            panic!("expected started");
        };
        state
            .append_delta(started.generation, &started.assistant.message_id, "hi")
            .unwrap();
        state
            .finish(started.generation, &started.assistant.message_id, "done", None)
            .unwrap();
        state.clear().unwrap();
        assert!(state.snapshot().unwrap().is_empty());
        assert_eq!(state.last_seq().unwrap(), 0);
    }

    #[test]
    fn restore_seeds_messages_and_continues_sequence() {
        let restored = ChatState::restore(
            vec![ChatMessage {
                message_id: "u-old".into(),
                session_id: MAIN_SESSION.into(),
                client_message_id: Some("old".into()),
                role: "user".into(),
                text: "old question".into(),
                status: "done".into(),
                error_code: None,
                created_at: "1".into(),
            }],
            7,
        );
        assert_eq!(restored.snapshot().unwrap().len(), 1);
        let StartResult::Started(started) = restored
            .start_exchange("client-new", "new question")
            .unwrap()
        else {
            panic!("expected started");
        };
        assert_eq!(started.user_seq, 7);
        assert_eq!(started.assistant_seq, 8);
    }

    #[test]
    fn start_exchange_is_idempotent() {
        let state = ChatState::default();
        let StartResult::Started(started) = state.start_exchange("client-1", "hello").unwrap()
        else {
            panic!("expected started");
        };
        assert!(state.is_busy().unwrap());
        state
            .finish(
                started.generation,
                &started.assistant.message_id,
                "done",
                None,
            )
            .unwrap();
        let StartResult::Existing(existing) = state.start_exchange("client-1", "hello").unwrap()
        else {
            panic!("expected existing");
        };
        assert_eq!(existing.message_id, "user-client-1");
        assert_eq!(state.snapshot().unwrap().len(), 2);
    }

    #[test]
    fn rejects_second_exchange_while_busy() {
        let state = ChatState::default();
        let StartResult::Started(started) = state.start_exchange("client-1", "hello").unwrap()
        else {
            panic!("expected started");
        };
        let error = match state.start_exchange("client-2", "again") {
            Err(error) => error,
            Ok(_) => panic!("expected busy error"),
        };
        assert_eq!(error.code, "CHAT_BUSY");
        state
            .finish(
                started.generation,
                &started.assistant.message_id,
                "done",
                None,
            )
            .unwrap();
        assert!(!state.is_busy().unwrap());
    }

    #[test]
    fn append_delta_and_finish_update_the_assistant_message() {
        let state = ChatState::default();
        let StartResult::Started(started) = state.start_exchange("client-1", "hello").unwrap()
        else {
            panic!("expected started");
        };
        assert!(state
            .append_delta(
                started.generation + 1,
                &started.assistant.message_id,
                "stale"
            )
            .unwrap()
            .is_none());
        let (message, _) = state
            .append_delta(started.generation, &started.assistant.message_id, "你")
            .unwrap()
            .unwrap();
        assert_eq!(message.text, "你");
        let (finished, _) = state
            .finish(
                started.generation,
                &started.assistant.message_id,
                "done",
                None,
            )
            .unwrap()
            .unwrap();
        assert_eq!(finished.status, "done");
        assert!(!state.is_busy().unwrap());
        assert!(state
            .append_delta(started.generation, &started.assistant.message_id, "late")
            .unwrap()
            .is_none());
    }

    #[test]
    fn cancel_marks_cancelled_and_finish_is_ignored() {
        let state = ChatState::default();
        let StartResult::Started(started) = state.start_exchange("client-1", "hello").unwrap()
        else {
            panic!("expected started");
        };
        let (cancelled, _) = state.cancel(&started.assistant.message_id).unwrap();
        assert_eq!(cancelled.status, "cancelled");
        assert!(!state.is_busy().unwrap());
        assert!(state
            .finish(
                started.generation,
                &started.assistant.message_id,
                "done",
                None
            )
            .unwrap()
            .is_none());
    }

    #[test]
    fn history_excludes_empty_assistant_and_keeps_last_turns() {
        let state = ChatState::default();
        let StartResult::Started(started) = state.start_exchange("client-1", "first").unwrap()
        else {
            panic!("expected started");
        };
        state
            .append_delta(started.generation, &started.assistant.message_id, "ok")
            .unwrap();
        state
            .finish(
                started.generation,
                &started.assistant.message_id,
                "done",
                None,
            )
            .unwrap();
        let StartResult::Started(second) = state.start_exchange("client-2", "second").unwrap()
        else {
            panic!("expected started");
        };
        assert_eq!(second.history.len(), 3);
        assert_eq!(second.history[0].role, "user");
        assert_eq!(second.history[1].role, "assistant");
        assert_eq!(second.history[2].text, "second");
        assert!(!second.history.iter().any(|message| message.text.is_empty()));
        state.cancel(&second.assistant.message_id).unwrap();
    }
}
