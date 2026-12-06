use rusqlite::{params, OptionalExtension, Transaction, TransactionBehavior};
use serde_json::Value;

use super::status::TaskStatus;
use super::{TaskDatabase, TaskError, TaskResult};

const EVENT_TYPES: &[&str] = &[
    "TASK_CREATED",
    "STATUS_CHANGED",
    "PLAN_READY",
    "TOOL_CALLED",
    "TOOL_RESULT",
    "PROGRESS",
    "APPROVAL_REQUIRED",
    "ERROR",
    "RECOVERY_RECONCILED",
];

#[derive(Debug, Clone)]
pub struct AppendEvent {
    pub event_id: String,
    pub kind: String,
    pub payload: Value,
    pub sequence: Option<i64>,
    pub occurred_at: String,
}

#[derive(Debug, Clone)]
pub struct TaskEventRecord {
    pub event_id: String,
    pub task_id: String,
    pub attempt_id: String,
    pub sequence: i64,
    pub kind: String,
    pub payload: Value,
    pub occurred_at: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EventApplyReason {
    Accepted,
    Duplicate,
    OutOfOrder,
    Terminal,
}

#[derive(Debug, Clone)]
pub struct EventApplyResult {
    pub reason: EventApplyReason,
    pub event: Option<TaskEventRecord>,
}

impl EventApplyResult {
    fn rejected(reason: EventApplyReason) -> Self {
        Self {
            reason,
            event: None,
        }
    }
}

fn map_event_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<TaskEventRecord> {
    let payload_json: String = row.get(5)?;
    Ok(TaskEventRecord {
        event_id: row.get(0)?,
        task_id: row.get(1)?,
        attempt_id: row.get(2)?,
        sequence: row.get(3)?,
        kind: row.get(4)?,
        payload: serde_json::from_str(&payload_json).unwrap_or(Value::Null),
        occurred_at: row.get(6)?,
    })
}

const EVENT_COLUMNS: &str =
    "event_id, task_id, attempt_id, sequence, kind, payload_json, created_at";

pub fn list_events(db: &TaskDatabase, task_id: &str) -> TaskResult<Vec<TaskEventRecord>> {
    let conn = db.lock()?;
    let mut statement = conn
        .prepare(
            "SELECT e.event_id, e.task_id, e.attempt_id, e.sequence, e.kind, \
                    e.payload_json, e.created_at \
             FROM task_events e \
             JOIN task_attempts a ON a.attempt_id = e.attempt_id \
             WHERE e.task_id = ?1 \
             ORDER BY a.attempt_no, e.sequence",
        )
        .map_err(TaskError::from)?;
    let rows = statement
        .query_map([task_id], map_event_row)
        .map_err(TaskError::from)?;
    let mut events = Vec::new();
    for row in rows {
        events.push(row.map_err(TaskError::from)?);
    }
    Ok(events)
}

pub fn append_event(
    db: &TaskDatabase,
    task_id: &str,
    event: AppendEvent,
) -> TaskResult<EventApplyResult> {
    let mut conn = db.lock()?;
    let transaction = conn
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(TaskError::from)?;
    let result = append_event_tx(&transaction, task_id, event)?;
    if result.reason == EventApplyReason::Accepted {
        transaction.commit().map_err(TaskError::from)?;
    }
    Ok(result)
}

pub(crate) fn append_event_tx(
    tx: &Transaction<'_>,
    task_id: &str,
    event: AppendEvent,
) -> TaskResult<EventApplyResult> {
    if event.event_id.trim().is_empty()
        || !EVENT_TYPES.contains(&event.kind.as_str())
        || event.sequence.is_some_and(|sequence| sequence < 1)
    {
        return Err(TaskError::invalid_input());
    }

    let task: Option<(String, String)> = tx
        .query_row(
            "SELECT status, attempt_id FROM tasks WHERE task_id = ?1",
            [task_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(TaskError::from)?;
    let Some((status, attempt_id)) = task else {
        return Err(TaskError::not_found());
    };
    let status = TaskStatus::parse(&status).ok_or_else(TaskError::invalid_input)?;

    let duplicate: Option<(String, i64, String)> = tx
        .query_row(
            "SELECT task_id, sequence, kind FROM task_events WHERE event_id = ?1",
            [&event.event_id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .optional()
        .map_err(TaskError::from)?;
    if let Some((existing_task, existing_sequence, existing_kind)) = duplicate {
        if existing_task == task_id
            && existing_sequence == event.sequence.unwrap_or(existing_sequence)
            && existing_kind == event.kind
        {
            return Ok(EventApplyResult::rejected(EventApplyReason::Duplicate));
        }
        return Err(TaskError::event_conflict());
    }
    if super::status::is_terminal(status) {
        return Ok(EventApplyResult::rejected(EventApplyReason::Terminal));
    }

    let max_sequence: i64 = tx
        .query_row(
            "SELECT COALESCE(MAX(sequence), 0) FROM task_events \
             WHERE task_id = ?1 AND attempt_id = ?2",
            params![task_id, attempt_id],
            |row| row.get(0),
        )
        .map_err(TaskError::from)?;
    let sequence = event.sequence.unwrap_or(max_sequence + 1);
    if sequence < max_sequence {
        return Ok(EventApplyResult::rejected(EventApplyReason::OutOfOrder));
    }
    if sequence == max_sequence && max_sequence > 0 {
        let existing_id: Option<String> = tx
            .query_row(
                "SELECT event_id FROM task_events \
                 WHERE task_id = ?1 AND attempt_id = ?2 AND sequence = ?3",
                params![task_id, attempt_id, sequence],
                |row| row.get(0),
            )
            .optional()
            .map_err(TaskError::from)?;
        if existing_id.as_deref() != Some(event.event_id.as_str()) {
            return Err(TaskError::event_conflict());
        }
    }

    let payload_json =
        serde_json::to_string(&event.payload).map_err(|_| TaskError::invalid_input())?;
    tx.execute(
        "INSERT INTO task_events \
         (event_id, task_id, attempt_id, sequence, kind, payload_json, created_at) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![
            event.event_id,
            task_id,
            attempt_id,
            sequence,
            event.kind,
            payload_json,
            event.occurred_at,
        ],
    )
    .map_err(TaskError::from)?;

    let stored = tx
        .query_row(
            &format!("SELECT {EVENT_COLUMNS} FROM task_events WHERE event_id = ?1"),
            [&event.event_id],
            map_event_row,
        )
        .map_err(TaskError::from)?;
    Ok(EventApplyResult {
        reason: EventApplyReason::Accepted,
        event: Some(stored),
    })
}

#[cfg(test)]
mod tests {
    use super::{append_event, list_events, AppendEvent, EventApplyReason};
    use crate::task_core::repository::{create_task, NewTask};
    use crate::task_core::test_support::{cleanup_database, temp_database_path};
    use crate::task_core::TaskDatabase;
    use serde_json::json;

    fn new_task(task_id: &str, attempt_id: &str) -> NewTask {
        NewTask::new(
            task_id,
            "session-1",
            "message-1",
            format!("{task_id}:idempotency"),
            attempt_id,
            "2026-12-06T00:00:00.000Z",
        )
    }

    fn event(event_id: &str, sequence: Option<i64>) -> AppendEvent {
        AppendEvent {
            event_id: event_id.into(),
            kind: "PROGRESS".into(),
            payload: json!({"summary": "working"}),
            sequence,
            occurred_at: "2026-12-06T00:00:01.000Z".into(),
        }
    }

    #[test]
    fn duplicate_out_of_order_sequence_conflict_and_ordered_reads() {
        let path = temp_database_path("events");
        let db = TaskDatabase::open(&path).unwrap();
        create_task(&db, new_task("task-1", "attempt-1")).unwrap();

        let accepted = append_event(&db, "task-1", event("event-2", Some(2))).unwrap();
        assert_eq!(accepted.reason, EventApplyReason::Accepted);
        assert_eq!(accepted.event.unwrap().sequence, 2);

        let duplicate = append_event(&db, "task-1", event("event-2", Some(2))).unwrap();
        assert_eq!(duplicate.reason, EventApplyReason::Duplicate);

        let late = append_event(&db, "task-1", event("event-late", Some(1))).unwrap();
        assert_eq!(late.reason, EventApplyReason::OutOfOrder);

        let conflict = append_event(&db, "task-1", event("event-conflict", Some(2)));
        assert_eq!(conflict.unwrap_err().code(), "TASK_EVENT_CONFLICT");

        let events = list_events(&db, "task-1").unwrap();
        assert_eq!(events.len(), 2, "TASK_CREATED plus one accepted event");
        assert_eq!(events[0].sequence, 1);
        assert_eq!(events[0].kind, "TASK_CREATED");
        assert_eq!(events[1].event_id, "event-2");
        drop(db);
        cleanup_database(&path);
    }

    #[test]
    fn duplicate_event_after_terminal_is_reported_as_duplicate() {
        let path = temp_database_path("events-duplicate-terminal");
        let db = TaskDatabase::open(&path).unwrap();
        create_task(&db, new_task("task-3", "attempt-3")).unwrap();
        let accepted = append_event(&db, "task-3", event("event-2", Some(2))).unwrap();
        assert_eq!(accepted.reason, EventApplyReason::Accepted);
        db.execute_for_test("UPDATE tasks SET status = 'SUCCEEDED' WHERE task_id = 'task-3'");

        let duplicate = append_event(&db, "task-3", event("event-2", Some(2))).unwrap();
        assert_eq!(duplicate.reason, EventApplyReason::Duplicate);
        assert_eq!(list_events(&db, "task-3").unwrap().len(), 2);
        drop(db);
        cleanup_database(&path);
    }

    #[test]
    fn terminal_task_rejects_new_events_before_duplicate_handling() {
        let path = temp_database_path("events-terminal");
        let db = TaskDatabase::open(&path).unwrap();
        create_task(&db, new_task("task-2", "attempt-2")).unwrap();
        db.execute_for_test("UPDATE tasks SET status = 'SUCCEEDED' WHERE task_id = 'task-2'");

        let result = append_event(&db, "task-2", event("event-3", Some(2))).unwrap();
        assert_eq!(result.reason, EventApplyReason::Terminal);
        let events = list_events(&db, "task-2").unwrap();
        assert_eq!(events.len(), 1);
        drop(db);
        cleanup_database(&path);
    }
}
