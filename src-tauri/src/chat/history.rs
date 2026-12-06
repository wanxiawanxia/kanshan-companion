use std::sync::Arc;

use rusqlite::{params, OptionalExtension, TransactionBehavior};

use crate::error::{AppError, AppResult};
use crate::task_core::TaskDatabase;

use super::protocol::ChatMessage;

const MAX_RESTORED_MESSAGES: i64 = 200;

#[derive(Debug, Clone)]
pub struct LoadedChatHistory {
    pub messages: Vec<ChatMessage>,
    pub last_seq: u64,
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatSessionRecord {
    pub session_id: String,
    pub updated_at: String,
    pub message_count: i64,
}

#[derive(Clone)]
pub struct ChatHistory {
    db: Arc<TaskDatabase>,
}

impl ChatHistory {
    pub fn new(db: Arc<TaskDatabase>) -> Self {
        Self { db }
    }

    pub fn save_message(&self, message: &ChatMessage, seq: u64) -> AppResult<()> {
        if !matches!(message.status.as_str(), "done" | "error" | "cancelled") {
            return Err(AppError::new(
                "CHAT_HISTORY_UNAVAILABLE",
                "聊天历史只接受最终消息",
            ));
        }
        let mut conn = self.db.lock().map_err(history_unavailable)?;
        let transaction = conn
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(history_unavailable)?;
        transaction
            .execute(
                "INSERT INTO chat_sessions(session_id, last_seq, created_at, updated_at) \
                 VALUES (?1, 0, ?2, ?2) ON CONFLICT(session_id) DO NOTHING",
                params![message.session_id, message.created_at],
            )
            .map_err(history_unavailable)?;
        transaction
            .execute(
                "INSERT INTO chat_messages(
                    message_id, session_id, client_message_id, role, text, status,
                    error_code, seq, created_at
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
                 ON CONFLICT(message_id) DO UPDATE SET
                    text = excluded.text,
                    status = excluded.status,
                    error_code = excluded.error_code",
                params![
                    message.message_id,
                    message.session_id,
                    message.client_message_id,
                    message.role,
                    message.text,
                    message.status,
                    message.error_code,
                    seq as i64,
                    message.created_at,
                ],
            )
            .map_err(history_unavailable)?;
        transaction
            .execute(
                "UPDATE chat_sessions
                 SET last_seq = MAX(last_seq, ?2), updated_at = ?3
                 WHERE session_id = ?1",
                params![message.session_id, seq as i64, message.created_at],
            )
            .map_err(history_unavailable)?;
        transaction.commit().map_err(history_unavailable)
    }

    pub fn list_sessions(&self) -> AppResult<Vec<ChatSessionRecord>> {
        let conn = self.db.lock().map_err(history_unavailable)?;
        let mut statement = conn
            .prepare(
                "SELECT s.session_id, s.updated_at, COUNT(m.message_id) \
                 FROM chat_sessions s LEFT JOIN chat_messages m ON m.session_id = s.session_id \
                 GROUP BY s.session_id, s.updated_at ORDER BY s.updated_at DESC",
            )
            .map_err(history_unavailable)?;
        let rows = statement
            .query_map([], |row| {
                Ok(ChatSessionRecord {
                    session_id: row.get(0)?,
                    updated_at: row.get(1)?,
                    message_count: row.get(2)?,
                })
            })
            .map_err(history_unavailable)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(history_unavailable)
    }

    pub fn ensure_session(&self, session_id: &str, now: &str) -> AppResult<()> {
        let conn = self.db.lock().map_err(history_unavailable)?;
        conn.execute(
            "INSERT INTO chat_sessions(session_id, last_seq, created_at, updated_at) \
             VALUES (?1, 0, ?2, ?2) ON CONFLICT(session_id) DO NOTHING",
            params![session_id, now],
        )
        .map_err(history_unavailable)?;
        Ok(())
    }

    pub fn delete_session(&self, session_id: &str) -> AppResult<()> {
        let mut conn = self.db.lock().map_err(history_unavailable)?;
        let transaction = conn
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(history_unavailable)?;
        transaction
            .execute("DELETE FROM chat_messages WHERE session_id = ?1", [session_id])
            .map_err(history_unavailable)?;
        transaction
            .execute("DELETE FROM chat_sessions WHERE session_id = ?1", [session_id])
            .map_err(history_unavailable)?;
        transaction.commit().map_err(history_unavailable)
    }

    pub fn clear_session(&self, session_id: &str) -> AppResult<()> {
        let mut conn = self.db.lock().map_err(history_unavailable)?;
        let transaction = conn
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(history_unavailable)?;
        transaction
            .execute(
                "DELETE FROM chat_messages WHERE session_id = ?1",
                [session_id],
            )
            .map_err(history_unavailable)?;
        transaction
            .execute(
                "DELETE FROM chat_sessions WHERE session_id = ?1",
                [session_id],
            )
            .map_err(history_unavailable)?;
        transaction.commit().map_err(history_unavailable)
    }

    pub fn load_session(&self, session_id: &str) -> AppResult<LoadedChatHistory> {
        let conn = self.db.lock().map_err(history_unavailable)?;
        let last_seq: u64 = conn
            .query_row(
                "SELECT last_seq FROM chat_sessions WHERE session_id = ?1",
                [session_id],
                |row| row.get::<_, i64>(0),
            )
            .optional()
            .map_err(history_unavailable)?
            .unwrap_or(0)
            .max(0) as u64;

        let mut statement = conn
            .prepare(
                "SELECT message_id, session_id, client_message_id, role, text, status, \
                        error_code, seq, created_at \
                 FROM chat_messages WHERE session_id = ?1 \
                 ORDER BY seq DESC LIMIT ?2",
            )
            .map_err(history_unavailable)?;
        let rows = statement
            .query_map(params![session_id, MAX_RESTORED_MESSAGES], |row| {
                Ok(ChatMessage {
                    message_id: row.get(0)?,
                    session_id: row.get(1)?,
                    client_message_id: row.get(2)?,
                    role: row.get(3)?,
                    text: row.get(4)?,
                    status: row.get(5)?,
                    error_code: row.get(6)?,
                    created_at: row.get(8)?,
                })
            })
            .map_err(history_unavailable)?;
        let mut messages = Vec::new();
        for row in rows {
            messages.push(row.map_err(history_unavailable)?);
        }
        messages.reverse();
        Ok(LoadedChatHistory { messages, last_seq })
    }
}

fn history_unavailable<T>(_: T) -> AppError {
    AppError::new("CHAT_HISTORY_UNAVAILABLE", "聊天历史暂时不可用")
}
