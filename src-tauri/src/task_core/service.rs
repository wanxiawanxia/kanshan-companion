use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::{params, OptionalExtension, TransactionBehavior};
use serde_json::json;

use super::events::{append_event_tx, list_events, AppendEvent, TaskEventRecord};
use super::planner::ExecutionPlan;
use super::repository::{
    create_task_idempotent, get_task, list_all_tasks, list_tasks_by_session, NewTask, TaskRecord,
};
use super::status::{can_transition, is_terminal, TaskStatus};
use super::{TaskDatabase, TaskError, TaskResult};

static ID_COUNTER: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone)]
pub struct EscalationInput {
    pub session_id: String,
    pub message_id: String,
    pub module_version: String,
    pub project_id: Option<String>,
    pub mode: String,
}

#[derive(Clone)]
pub struct TaskService {
    db: Arc<TaskDatabase>,
}

impl TaskService {
    pub fn new(db: Arc<TaskDatabase>) -> Self {
        Self { db }
    }

    pub(crate) fn database(&self) -> &TaskDatabase {
        &self.db
    }

    pub fn create_or_get(&self, input: EscalationInput) -> TaskResult<(TaskRecord, bool)> {
        if input.session_id.trim().is_empty()
            || input.message_id.trim().is_empty()
            || input.module_version.trim().is_empty()
        {
            return Err(TaskError::invalid_input());
        }
        let key = format!(
            "{}:{}:{}",
            input.session_id, input.message_id, input.module_version
        );
        let now = now_timestamp();
        let task = NewTask {
            task_id: new_id("task"),
            session_id: input.session_id,
            source_client_message_id: input.message_id,
            idempotency_key: key,
            attempt_id: new_id("attempt"),
            module_id: None,
            module_version: Some(input.module_version),
            project_id: input.project_id,
            mode: input.mode,
            created_at: now,
        };
        create_task_idempotent(&self.db, task)
    }

    pub fn get(&self, task_id: &str) -> TaskResult<TaskRecord> {
        get_task(&self.db, task_id)
    }

    pub fn list_by_session(&self, session_id: &str) -> TaskResult<Vec<TaskRecord>> {
        list_tasks_by_session(&self.db, session_id)
    }

    pub fn events(&self, task_id: &str) -> TaskResult<Vec<TaskEventRecord>> {
        list_events(&self.db, task_id)
    }

    pub fn transition(
        &self,
        task_id: &str,
        to: TaskStatus,
        confirmed_stopped: Option<bool>,
    ) -> TaskResult<TaskRecord> {
        let mut conn = self.db.lock()?;
        let transaction = conn
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(TaskError::from)?;
        let (status, row_version): (String, i64) = transaction
            .query_row(
                "SELECT status, row_version FROM tasks WHERE task_id = ?1",
                [task_id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .map_err(TaskError::from)?;
        let from = TaskStatus::parse(&status).ok_or_else(TaskError::invalid_input)?;
        if !can_transition(from, to, confirmed_stopped) {
            return Err(TaskError::invalid_transition());
        }

        append_event_tx(
            &transaction,
            task_id,
            AppendEvent {
                event_id: new_id("event"),
                kind: "STATUS_CHANGED".into(),
                payload: json!({"from": from.as_str(), "to": to.as_str()}),
                sequence: None,
                occurred_at: now_timestamp(),
            },
        )?;
        let changed = transaction
            .execute(
                "UPDATE tasks SET status = ?1, updated_at = ?2, row_version = row_version + 1 \
                 WHERE task_id = ?3 AND row_version = ?4",
                params![to.as_str(), now_timestamp(), task_id, row_version],
            )
            .map_err(TaskError::from)?;
        if changed != 1 {
            return Err(TaskError::event_conflict());
        }
        transaction.commit().map_err(TaskError::from)?;
        drop(conn);
        self.get(task_id)
    }

    pub fn latest_plan(&self, task_id: &str) -> TaskResult<Option<ExecutionPlan>> {
        let events = list_events(&self.db, task_id)?;
        for event in events.into_iter().rev() {
            if event.kind == "PLAN_READY" {
                return serde_json::from_value(event.payload)
                    .map(Some)
                    .map_err(|_| TaskError::invalid_input());
            }
        }
        Ok(None)
    }

    pub fn append_execution_event(
        &self,
        task_id: &str,
        kind: &str,
        payload: serde_json::Value,
    ) -> TaskResult<()> {
        let mut conn = self.db.lock()?;
        let transaction = conn
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(TaskError::from)?;
        append_event_tx(
            &transaction,
            task_id,
            AppendEvent {
                event_id: new_id("event"),
                kind: kind.into(),
                payload,
                sequence: None,
                occurred_at: now_timestamp(),
            },
        )?;
        transaction.commit().map_err(TaskError::from)?;
        Ok(())
    }

    pub fn record_plan(
        &self,
        task_id: &str,
        plan: &crate::task_core::planner::ExecutionPlan,
    ) -> TaskResult<()> {
        let mut conn = self.db.lock()?;
        let transaction = conn
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(TaskError::from)?;
        let status: String = transaction
            .query_row(
                "SELECT status FROM tasks WHERE task_id = ?1",
                [task_id],
                |row| row.get(0),
            )
            .map_err(TaskError::from)?;
        if TaskStatus::parse(&status) != Some(TaskStatus::Queued) {
            return Err(TaskError::invalid_transition());
        }
        let payload =
            serde_json::to_value(plan).map_err(|_| TaskError::invalid_input())?;
        append_event_tx(
            &transaction,
            task_id,
            AppendEvent {
                event_id: new_id("event"),
                kind: "PLAN_READY".into(),
                payload,
                sequence: None,
                occurred_at: now_timestamp(),
            },
        )?;
        transaction.commit().map_err(TaskError::from)?;
        Ok(())
    }

    pub fn start_preflight(&self, task_id: &str) -> TaskResult<TaskRecord> {
        let task = self.get(task_id)?;
        match task.status {
            TaskStatus::Queued => return Ok(task),
            TaskStatus::Draft => {
                self.transition(task_id, TaskStatus::Preflight, None)?;
                self.transition(task_id, TaskStatus::Queued, None)
            }
            TaskStatus::Preflight => self.transition(task_id, TaskStatus::Queued, None),
            _ => Err(TaskError::invalid_transition()),
        }
    }

    pub fn request_cancel(&self, task_id: &str) -> TaskResult<TaskRecord> {
        let task = self.get(task_id)?;
        match task.status {
            TaskStatus::Cancelled | TaskStatus::Cancelling => Ok(task),
            TaskStatus::Draft
            | TaskStatus::Preflight
            | TaskStatus::Queued
            | TaskStatus::WaitingApproval => {
                self.transition(task_id, TaskStatus::Cancelling, None)?;
                self.confirm_cancelled(task_id, true)
            }
            _ => self.transition(task_id, TaskStatus::Cancelling, None),
        }
    }

    pub fn confirm_cancelled(
        &self,
        task_id: &str,
        confirmed_stopped: bool,
    ) -> TaskResult<TaskRecord> {
        let task = self.get(task_id)?;
        if task.status == TaskStatus::Cancelled {
            return Ok(task);
        }
        self.transition(task_id, TaskStatus::Cancelled, Some(confirmed_stopped))
    }

    pub fn retry(&self, task_id: &str) -> TaskResult<TaskRecord> {
        let mut conn = self.db.lock()?;
        let transaction = conn
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(TaskError::from)?;
        let current: Option<(String, i64)> = transaction
            .query_row(
                "SELECT status, row_version FROM tasks WHERE task_id = ?1",
                [task_id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()
            .map_err(TaskError::from)?;
        let Some((current_status, row_version)) = current else {
            return Err(TaskError::not_found());
        };
        let current_status =
            TaskStatus::parse(&current_status).ok_or_else(TaskError::invalid_input)?;
        if !matches!(
            current_status,
            TaskStatus::Failed | TaskStatus::Cancelled | TaskStatus::Interrupted
        ) {
            return Err(TaskError::invalid_transition());
        }

        let attempt_no: i64 = transaction
            .query_row(
                "SELECT COALESCE(MAX(attempt_no), 0) + 1 FROM task_attempts WHERE task_id = ?1",
                [task_id],
                |row| row.get(0),
            )
            .map_err(TaskError::from)?;
        let attempt_id = new_id("attempt");
        let now = now_timestamp();
        transaction
            .execute(
                "INSERT INTO task_attempts (attempt_id, task_id, attempt_no, preflight_json, created_at) \
                 VALUES (?1, ?2, ?3, NULL, ?4)",
                params![attempt_id, task_id, attempt_no, now],
            )
            .map_err(TaskError::from)?;
        let changed = transaction
            .execute(
                "UPDATE tasks SET attempt_id = ?1, status = 'DRAFT', updated_at = ?2, \
                 row_version = row_version + 1 WHERE task_id = ?3 AND row_version = ?4",
                params![attempt_id, now, task_id, row_version],
            )
            .map_err(TaskError::from)?;
        if changed != 1 {
            return Err(TaskError::event_conflict());
        }
        append_event_tx(
            &transaction,
            task_id,
            AppendEvent {
                event_id: new_id("event"),
                kind: "STATUS_CHANGED".into(),
                payload: json!({"from": current_status.as_str(), "to": "DRAFT", "attemptNo": attempt_no}),
                sequence: None,
                occurred_at: now,
            },
        )?;
        transaction.commit().map_err(TaskError::from)?;
        drop(conn);
        self.get(task_id)
    }

    pub fn recover_after_restart(&self) -> TaskResult<Vec<TaskRecord>> {
        let mut recovered = Vec::new();
        for task in list_all_tasks(&self.db)? {
            if is_terminal(task.status) {
                continue;
            }
            recovered.push(self.recover_one(&task.task_id)?);
        }
        Ok(recovered)
    }

    fn recover_one(&self, task_id: &str) -> TaskResult<TaskRecord> {
        let mut conn = self.db.lock()?;
        let transaction = conn
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(TaskError::from)?;
        let current: Option<(String, i64)> = transaction
            .query_row(
                "SELECT status, row_version FROM tasks WHERE task_id = ?1",
                [task_id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()
            .map_err(TaskError::from)?;
        let Some((status, row_version)) = current else {
            return Err(TaskError::not_found());
        };
        let status = TaskStatus::parse(&status).ok_or_else(TaskError::invalid_input)?;
        if is_terminal(status) {
            drop(transaction);
            drop(conn);
            return self.get(task_id);
        }
        let reason = match status {
            TaskStatus::Running | TaskStatus::Cancelling => "OUTCOME_UNKNOWN",
            TaskStatus::WaitingApproval => "APPROVAL_EXPIRED",
            _ => "RESTART_NO_EXECUTOR",
        };
        let now = now_timestamp();
        for kind in ["STATUS_CHANGED", "RECOVERY_RECONCILED"] {
            let payload = if kind == "STATUS_CHANGED" {
                json!({"from": status.as_str(), "to": "INTERRUPTED", "reason": reason})
            } else {
                json!({"reason": reason, "outcomeUnknown": reason == "OUTCOME_UNKNOWN"})
            };
            append_event_tx(
                &transaction,
                task_id,
                AppendEvent {
                    event_id: new_id("event"),
                    kind: kind.into(),
                    payload,
                    sequence: None,
                    occurred_at: now.clone(),
                },
            )?;
        }
        let changed = transaction
            .execute(
                "UPDATE tasks SET status = 'INTERRUPTED', updated_at = ?1, \
                 row_version = row_version + 1 WHERE task_id = ?2 AND row_version = ?3",
                params![now, task_id, row_version],
            )
            .map_err(TaskError::from)?;
        if changed != 1 {
            return Err(TaskError::event_conflict());
        }
        transaction.commit().map_err(TaskError::from)?;
        drop(conn);
        self.get(task_id)
    }
}

fn now_timestamp() -> String {
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or(0);
    format!("unix-ms:{millis:020}")
}

fn new_id(prefix: &str) -> String {
    let sequence = ID_COUNTER.fetch_add(1, Ordering::Relaxed);
    format!(
        "{prefix}-{}-{}-{sequence}",
        std::process::id(),
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|duration| duration.as_millis())
            .unwrap_or(0)
    )
}
