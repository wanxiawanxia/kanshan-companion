use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde_json::json;

use super::status::TaskStatus;
use super::{TaskDatabase, TaskError, TaskResult};

#[derive(Debug, Clone)]
pub struct NewTask {
    pub task_id: String,
    pub session_id: String,
    pub source_client_message_id: String,
    pub idempotency_key: String,
    pub attempt_id: String,
    pub module_id: Option<String>,
    pub module_version: Option<String>,
    pub project_id: Option<String>,
    pub mode: String,
    pub created_at: String,
}

impl NewTask {
    pub fn new(
        task_id: impl Into<String>,
        session_id: impl Into<String>,
        source_client_message_id: impl Into<String>,
        idempotency_key: impl Into<String>,
        attempt_id: impl Into<String>,
        created_at: impl Into<String>,
    ) -> Self {
        Self {
            task_id: task_id.into(),
            session_id: session_id.into(),
            source_client_message_id: source_client_message_id.into(),
            idempotency_key: idempotency_key.into(),
            attempt_id: attempt_id.into(),
            module_id: None,
            module_version: None,
            project_id: None,
            mode: "workbench".into(),
            created_at: created_at.into(),
        }
    }
}

#[derive(Debug, Clone)]
pub struct TaskRecord {
    pub task_id: String,
    pub session_id: String,
    pub source_client_message_id: String,
    pub idempotency_key: String,
    pub attempt_id: String,
    pub module_id: Option<String>,
    pub module_version: Option<String>,
    pub project_id: Option<String>,
    pub mode: String,
    pub status: TaskStatus,
    pub created_at: String,
    pub updated_at: String,
    pub row_version: i64,
}

const TASK_COLUMNS: &str = "task_id, session_id, source_client_message_id, idempotency_key, \
    attempt_id, module_id, module_version, project_id, mode, status, created_at, updated_at, row_version";

fn map_task_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<TaskRecord> {
    let status: String = row.get(9)?;
    Ok(TaskRecord {
        task_id: row.get(0)?,
        session_id: row.get(1)?,
        source_client_message_id: row.get(2)?,
        idempotency_key: row.get(3)?,
        attempt_id: row.get(4)?,
        module_id: row.get(5)?,
        module_version: row.get(6)?,
        project_id: row.get(7)?,
        mode: row.get(8)?,
        status: TaskStatus::parse(&status).unwrap_or(TaskStatus::Interrupted),
        created_at: row.get(10)?,
        updated_at: row.get(11)?,
        row_version: row.get(12)?,
    })
}

pub(crate) fn get_task_with_conn(
    conn: &Connection,
    task_id: &str,
) -> TaskResult<Option<TaskRecord>> {
    conn.query_row(
        &format!("SELECT {TASK_COLUMNS} FROM tasks WHERE task_id = ?1"),
        [task_id],
        map_task_row,
    )
    .optional()
    .map_err(TaskError::from)
}

pub fn get_task(db: &TaskDatabase, task_id: &str) -> TaskResult<TaskRecord> {
    let conn = db.lock()?;
    get_task_with_conn(&conn, task_id)?.ok_or_else(TaskError::not_found)
}

pub(crate) fn find_by_idempotency_key_with_conn(
    conn: &Connection,
    session_id: &str,
    key: &str,
) -> TaskResult<Option<TaskRecord>> {
    conn.query_row(
        &format!("SELECT {TASK_COLUMNS} FROM tasks WHERE session_id = ?1 AND idempotency_key = ?2"),
        params![session_id, key],
        map_task_row,
    )
    .optional()
    .map_err(TaskError::from)
}

pub fn list_tasks_by_session(db: &TaskDatabase, session_id: &str) -> TaskResult<Vec<TaskRecord>> {
    let conn = db.lock()?;
    let mut statement = conn
        .prepare(&format!(
            "SELECT {TASK_COLUMNS} FROM tasks WHERE session_id = ?1 ORDER BY created_at, task_id"
        ))
        .map_err(TaskError::from)?;
    let rows = statement
        .query_map([session_id], map_task_row)
        .map_err(TaskError::from)?;
    let mut tasks = Vec::new();
    for row in rows {
        tasks.push(row.map_err(TaskError::from)?);
    }
    Ok(tasks)
}

pub fn list_all_tasks(db: &TaskDatabase) -> TaskResult<Vec<TaskRecord>> {
    let conn = db.lock()?;
    let mut statement = conn
        .prepare(&format!(
            "SELECT {TASK_COLUMNS} FROM tasks ORDER BY created_at, task_id"
        ))
        .map_err(TaskError::from)?;
    let rows = statement
        .query_map([], map_task_row)
        .map_err(TaskError::from)?;
    let mut tasks = Vec::new();
    for row in rows {
        tasks.push(row.map_err(TaskError::from)?);
    }
    Ok(tasks)
}

pub fn create_task_idempotent(db: &TaskDatabase, task: NewTask) -> TaskResult<(TaskRecord, bool)> {
    let mut conn = db.lock()?;
    let transaction = conn
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(TaskError::from)?;

    if let Some(existing) =
        find_by_idempotency_key_with_conn(&transaction, &task.session_id, &task.idempotency_key)?
    {
        return Ok((existing, false));
    }

    transaction
        .execute(
            "INSERT INTO tasks (
                task_id, session_id, source_client_message_id, idempotency_key,
                attempt_id, module_id, module_version, project_id, mode, status,
                created_at, updated_at, row_version
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'DRAFT', ?10, ?10, 0)",
            params![
                task.task_id,
                task.session_id,
                task.source_client_message_id,
                task.idempotency_key,
                task.attempt_id,
                task.module_id,
                task.module_version,
                task.project_id,
                task.mode,
                task.created_at,
            ],
        )
        .map_err(TaskError::from)?;
    transaction
        .execute(
            "INSERT INTO task_attempts (attempt_id, task_id, attempt_no, preflight_json, created_at) \
             VALUES (?1, ?2, 1, NULL, ?3)",
            params![task.attempt_id, task.task_id, task.created_at],
        )
        .map_err(TaskError::from)?;

    transaction
        .execute(
            "INSERT INTO task_events \
             (event_id, task_id, attempt_id, sequence, kind, payload_json, created_at) \
             VALUES (?1, ?2, ?3, 1, 'TASK_CREATED', ?4, ?5)",
            params![
                format!("event-{}", task.task_id),
                task.task_id,
                task.attempt_id,
                serde_json::to_string(&json!({"sessionId": task.session_id}))
                    .map_err(|_| TaskError::invalid_input())?,
                task.created_at,
            ],
        )
        .map_err(TaskError::from)?;
    transaction.commit().map_err(TaskError::from)?;
    drop(conn);
    Ok((get_task(db, &task.task_id)?, true))
}

pub fn create_task(db: &TaskDatabase, task: NewTask) -> TaskResult<TaskRecord> {
    create_task_idempotent(db, task).map(|(record, _)| record)
}
