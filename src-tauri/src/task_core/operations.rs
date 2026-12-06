use rusqlite::{params, OptionalExtension, TransactionBehavior};

use super::{TaskDatabase, TaskError, TaskResult};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OperationState {
    Prepared,
    Executing,
    Done,
    Failed,
    OutcomeUnknown,
    Undone,
}

impl OperationState {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Prepared => "PREPARED",
            Self::Executing => "EXECUTING",
            Self::Done => "DONE",
            Self::Failed => "FAILED",
            Self::OutcomeUnknown => "OUTCOME_UNKNOWN",
            Self::Undone => "UNDONE",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        Some(match value {
            "PREPARED" => Self::Prepared,
            "EXECUTING" => Self::Executing,
            "DONE" => Self::Done,
            "FAILED" => Self::Failed,
            "OUTCOME_UNKNOWN" => Self::OutcomeUnknown,
            "UNDONE" => Self::Undone,
            _ => return None,
        })
    }

    fn can_transition(self, to: Self) -> bool {
        matches!(
            (self, to),
            (Self::Prepared, Self::Executing)
                | (Self::Prepared, Self::Failed)
                | (Self::Executing, Self::Done)
                | (Self::Executing, Self::Failed)
                | (Self::Executing, Self::OutcomeUnknown)
                | (Self::Done, Self::Undone)
        )
    }

    fn is_terminal(self) -> bool {
        matches!(self, Self::Failed | Self::OutcomeUnknown | Self::Undone)
    }
}

#[derive(Debug, Clone)]
pub struct NewOperation {
    pub operation_id: String,
    pub task_id: String,
    pub attempt_id: String,
    pub server_id: Option<String>,
    pub tool_name: String,
    pub arguments_hash: String,
    pub created_at: String,
}

#[derive(Debug, Clone)]
pub struct OperationRecord {
    pub operation_id: String,
    pub task_id: String,
    pub attempt_id: String,
    pub server_id: Option<String>,
    pub tool_name: String,
    pub arguments_hash: String,
    pub state: OperationState,
    pub created_at: String,
    pub updated_at: String,
    pub row_version: i64,
}

#[derive(Debug, Clone)]
pub struct OperationEvent {
    pub event_id: String,
    pub operation_id: String,
    pub sequence: i64,
    pub state: OperationState,
    pub reason_code: Option<String>,
    pub created_at: String,
}

const OPERATION_COLUMNS: &str = "operation_id, task_id, attempt_id, server_id, tool_name, \
    arguments_hash, state, created_at, updated_at, row_version";

fn map_operation(row: &rusqlite::Row<'_>) -> rusqlite::Result<OperationRecord> {
    let state: String = row.get(6)?;
    Ok(OperationRecord {
        operation_id: row.get(0)?,
        task_id: row.get(1)?,
        attempt_id: row.get(2)?,
        server_id: row.get(3)?,
        tool_name: row.get(4)?,
        arguments_hash: row.get(5)?,
        state: OperationState::parse(&state).unwrap_or(OperationState::OutcomeUnknown),
        created_at: row.get(7)?,
        updated_at: row.get(8)?,
        row_version: row.get(9)?,
    })
}

pub fn get_operation(db: &TaskDatabase, operation_id: &str) -> TaskResult<OperationRecord> {
    let conn = db.lock()?;
    conn.query_row(
        &format!("SELECT {OPERATION_COLUMNS} FROM operations WHERE operation_id = ?1"),
        [operation_id],
        map_operation,
    )
    .optional()
    .map_err(TaskError::from)?
    .ok_or_else(TaskError::operation_not_found)
}

pub fn list_operations_for_task(
    db: &TaskDatabase,
    task_id: &str,
) -> TaskResult<Vec<OperationRecord>> {
    let conn = db.lock()?;
    let mut statement = conn
        .prepare(&format!(
            "SELECT {OPERATION_COLUMNS} FROM operations WHERE task_id = ?1 \
             ORDER BY created_at, operation_id"
        ))
        .map_err(TaskError::from)?;
    let rows = statement
        .query_map([task_id], map_operation)
        .map_err(TaskError::from)?;
    let mut operations = Vec::new();
    for row in rows {
        operations.push(row.map_err(TaskError::from)?);
    }
    Ok(operations)
}

pub fn list_operation_events(
    db: &TaskDatabase,
    operation_id: &str,
) -> TaskResult<Vec<OperationEvent>> {
    let conn = db.lock()?;
    let mut statement = conn
        .prepare(
            "SELECT event_id, operation_id, sequence, state, reason_code, created_at \
             FROM operation_events WHERE operation_id = ?1 ORDER BY sequence",
        )
        .map_err(TaskError::from)?;
    let rows = statement
        .query_map([operation_id], |row| {
            let state: String = row.get(3)?;
            Ok(OperationEvent {
                event_id: row.get(0)?,
                operation_id: row.get(1)?,
                sequence: row.get(2)?,
                state: OperationState::parse(&state).unwrap_or(OperationState::OutcomeUnknown),
                reason_code: row.get(4)?,
                created_at: row.get(5)?,
            })
        })
        .map_err(TaskError::from)?;
    let mut events = Vec::new();
    for row in rows {
        events.push(row.map_err(TaskError::from)?);
    }
    Ok(events)
}

pub fn prepare_operation(
    db: &TaskDatabase,
    operation: NewOperation,
) -> TaskResult<(OperationRecord, bool)> {
    validate_operation(&operation)?;
    let mut conn = db.lock()?;
    let transaction = conn
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(TaskError::from)?;
    let existing: Option<OperationRecord> = transaction
        .query_row(
            &format!("SELECT {OPERATION_COLUMNS} FROM operations WHERE operation_id = ?1"),
            [&operation.operation_id],
            map_operation,
        )
        .optional()
        .map_err(TaskError::from)?;
    if let Some(existing) = existing {
        if existing.task_id == operation.task_id
            && existing.attempt_id == operation.attempt_id
            && existing.server_id == operation.server_id
            && existing.tool_name == operation.tool_name
            && existing.arguments_hash == operation.arguments_hash
        {
            return Ok((existing, false));
        }
        return Err(TaskError::operation_conflict());
    }

    transaction
        .execute(
            "INSERT INTO operations(
                operation_id, task_id, attempt_id, server_id, tool_name,
                arguments_hash, state, result_json, created_at, updated_at, row_version
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'PREPARED', NULL, ?7, ?7, 0)",
            params![
                operation.operation_id,
                operation.task_id,
                operation.attempt_id,
                operation.server_id,
                operation.tool_name,
                operation.arguments_hash,
                operation.created_at,
            ],
        )
        .map_err(TaskError::from)?;
    insert_event(
        &transaction,
        &operation.operation_id,
        1,
        OperationState::Prepared,
        None,
        &operation.created_at,
    )?;
    transaction.commit().map_err(TaskError::from)?;
    drop(conn);
    Ok((get_operation(db, &operation.operation_id)?, true))
}

pub fn transition_operation(
    db: &TaskDatabase,
    operation_id: &str,
    to: OperationState,
    reason_code: &str,
    now: &str,
) -> TaskResult<OperationRecord> {
    validate_reason(reason_code)?;
    let mut conn = db.lock()?;
    let transaction = conn
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(TaskError::from)?;
    let current: Option<(String, i64)> = transaction
        .query_row(
            "SELECT state, row_version FROM operations WHERE operation_id = ?1",
            [operation_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(TaskError::from)?;
    let Some((state, row_version)) = current else {
        return Err(TaskError::operation_not_found());
    };
    let from = OperationState::parse(&state).ok_or_else(TaskError::invalid_input)?;
    if from.is_terminal() || !from.can_transition(to) {
        return Err(TaskError::operation_invalid_transition());
    }
    let sequence: i64 = transaction
        .query_row(
            "SELECT COALESCE(MAX(sequence), 0) + 1 FROM operation_events WHERE operation_id = ?1",
            [operation_id],
            |row| row.get(0),
        )
        .map_err(TaskError::from)?;
    insert_event(
        &transaction,
        operation_id,
        sequence,
        to,
        Some(reason_code),
        now,
    )?;
    let changed = transaction
        .execute(
            "UPDATE operations SET state = ?1, updated_at = ?2, row_version = row_version + 1 \
             WHERE operation_id = ?3 AND row_version = ?4",
            params![to.as_str(), now, operation_id, row_version],
        )
        .map_err(TaskError::from)?;
    if changed != 1 {
        return Err(TaskError::operation_conflict());
    }
    transaction.commit().map_err(TaskError::from)?;
    drop(conn);
    get_operation(db, operation_id)
}

pub fn recover_executing_operations(
    db: &TaskDatabase,
    now: &str,
) -> TaskResult<Vec<OperationRecord>> {
    let conn = db.lock()?;
    let mut statement = conn
        .prepare(&format!(
            "SELECT {OPERATION_COLUMNS} FROM operations WHERE state = 'EXECUTING'"
        ))
        .map_err(TaskError::from)?;
    let rows = statement
        .query_map([], map_operation)
        .map_err(TaskError::from)?;
    let mut ids = Vec::new();
    for row in rows {
        ids.push(row.map_err(TaskError::from)?.operation_id);
    }
    drop(statement);
    drop(conn);

    let mut recovered = Vec::new();
    for id in ids {
        recovered.push(transition_operation(
            db,
            &id,
            OperationState::OutcomeUnknown,
            "RESTART_OUTCOME_UNKNOWN",
            now,
        )?);
    }
    Ok(recovered)
}

fn validate_operation(operation: &NewOperation) -> TaskResult<()> {
    if operation.operation_id.trim().is_empty()
        || operation.task_id.trim().is_empty()
        || operation.attempt_id.trim().is_empty()
        || operation.tool_name.trim().is_empty()
        || operation.arguments_hash.len() < 8
        || operation.arguments_hash.len() > 128
        || !operation
            .arguments_hash
            .chars()
            .all(|ch| ch.is_ascii_hexdigit())
    {
        return Err(TaskError::invalid_input());
    }
    Ok(())
}

fn validate_reason(reason_code: &str) -> TaskResult<()> {
    if reason_code.is_empty()
        || reason_code.len() > 64
        || !reason_code
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || ch == '_' || ch == '-')
    {
        return Err(TaskError::invalid_input());
    }
    Ok(())
}

fn insert_event(
    transaction: &rusqlite::Transaction<'_>,
    operation_id: &str,
    sequence: i64,
    state: OperationState,
    reason_code: Option<&str>,
    created_at: &str,
) -> TaskResult<()> {
    transaction
        .execute(
            "INSERT INTO operation_events(
                event_id, operation_id, sequence, state, reason_code, created_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                format!("op-event-{operation_id}-{sequence}"),
                operation_id,
                sequence,
                state.as_str(),
                reason_code,
                created_at,
            ],
        )
        .map_err(TaskError::from)?;
    Ok(())
}
