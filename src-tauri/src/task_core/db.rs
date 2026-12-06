use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use rusqlite::Connection;

use super::error::{TaskError, TaskResult};

const INITIAL_SCHEMA: &str = r#"
CREATE TABLE tasks (
    task_id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    source_client_message_id TEXT NOT NULL,
    idempotency_key TEXT NOT NULL,
    attempt_id TEXT NOT NULL,
    module_id TEXT,
    module_version TEXT,
    project_id TEXT,
    mode TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    row_version INTEGER NOT NULL DEFAULT 0,
    UNIQUE(session_id, idempotency_key)
);

CREATE TABLE task_attempts (
    attempt_id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL REFERENCES tasks(task_id),
    attempt_no INTEGER NOT NULL,
    preflight_json TEXT,
    created_at TEXT NOT NULL,
    UNIQUE(task_id, attempt_no)
);

CREATE TABLE task_events (
    event_id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL REFERENCES tasks(task_id),
    attempt_id TEXT NOT NULL,
    sequence INTEGER NOT NULL,
    kind TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE(task_id, attempt_id, sequence),
    UNIQUE(task_id, attempt_id, event_id)
);

CREATE TABLE operations (
    operation_id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL REFERENCES tasks(task_id),
    attempt_id TEXT NOT NULL,
    server_id TEXT,
    tool_name TEXT,
    arguments_hash TEXT,
    state TEXT NOT NULL,
    result_json TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX idx_tasks_session_updated ON tasks(session_id, updated_at);
CREATE INDEX idx_events_task_attempt_sequence
    ON task_events(task_id, attempt_id, sequence);
CREATE INDEX idx_operations_task_state ON operations(task_id, state);
"#;

const MIGRATIONS: &[(i64, &str)] = &[(1, INITIAL_SCHEMA)];

pub struct TaskDatabase {
    conn: Mutex<Connection>,
}

impl TaskDatabase {
    pub fn open(path: impl AsRef<Path>) -> TaskResult<Self> {
        let path = path.as_ref();
        if let Some(parent) = path
            .parent()
            .filter(|parent| !parent.as_os_str().is_empty())
        {
            std::fs::create_dir_all(parent).map_err(|_| TaskError::unavailable())?;
        }

        let conn = Connection::open(path).map_err(TaskError::from)?;
        conn.execute_batch(
            "PRAGMA foreign_keys = ON;
             PRAGMA busy_timeout = 5000;
             PRAGMA journal_mode = WAL;
             PRAGMA synchronous = NORMAL;",
        )
        .map_err(TaskError::from)?;

        // Force SQLite to inspect the file before treating migration errors as migration failures.
        conn.query_row("SELECT COUNT(*) FROM sqlite_master", [], |row| {
            row.get::<_, i64>(0)
        })
        .map_err(TaskError::from)?;

        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS schema_migrations (
                version INTEGER PRIMARY KEY,
                applied_at TEXT NOT NULL
            );",
        )
        .map_err(TaskError::from)?;
        migrate(&conn)?;

        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    pub fn open_default() -> TaskResult<Self> {
        Self::open(default_database_path().ok_or_else(TaskError::unavailable)?)
    }

    #[allow(dead_code)] // T-C03 repository consumes this connection guard.
    pub(crate) fn lock(&self) -> TaskResult<MutexGuard<'_, Connection>> {
        self.conn.lock().map_err(|_| TaskError::unavailable())
    }

    #[cfg(test)]
    fn connection(&self) -> MutexGuard<'_, Connection> {
        self.conn
            .lock()
            .expect("task database mutex should not be poisoned")
    }
}

pub fn default_database_path() -> Option<PathBuf> {
    std::env::var_os("APPDATA").map(|appdata| {
        PathBuf::from(appdata)
            .join("KanshanCompanion")
            .join("tasks.sqlite3")
    })
}

fn migrate(conn: &Connection) -> TaskResult<()> {
    let latest: Option<i64> = conn
        .query_row("SELECT MAX(version) FROM schema_migrations", [], |row| {
            row.get(0)
        })
        .map_err(TaskError::from)?;
    if latest.unwrap_or(0) > MIGRATIONS.last().map(|(version, _)| *version).unwrap_or(0) {
        return Err(TaskError::migration_failed());
    }

    for (version, sql) in MIGRATIONS {
        let applied: bool = conn
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM schema_migrations WHERE version = ?1)",
                [version],
                |row| row.get(0),
            )
            .map_err(TaskError::from)?;
        if applied {
            continue;
        }

        let transaction = conn
            .unchecked_transaction()
            .map_err(|_| TaskError::migration_failed())?;
        transaction
            .execute_batch(sql)
            .map_err(|_| TaskError::migration_failed())?;
        transaction
            .execute(
                "INSERT INTO schema_migrations(version, applied_at) \
                 VALUES (?1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
                [version],
            )
            .map_err(|_| TaskError::migration_failed())?;
        transaction
            .commit()
            .map_err(|_| TaskError::migration_failed())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::TaskDatabase;
    use crate::task_core::TaskError;
    use std::path::{Path, PathBuf};

    fn temp_path(label: &str) -> PathBuf {
        std::env::temp_dir().join(format!(
            "kanshan-task-db-{}-{label}.sqlite3",
            std::process::id()
        ))
    }

    fn open_error(path: &Path) -> TaskError {
        match TaskDatabase::open(path) {
            Ok(_) => panic!("database open should fail"),
            Err(error) => error,
        }
    }

    fn remove_database(path: &PathBuf) {
        let _ = std::fs::remove_file(path);
        let _ = std::fs::remove_file(format!("{}-wal", path.display()));
        let _ = std::fs::remove_file(format!("{}-shm", path.display()));
    }

    #[test]
    fn first_open_migrates_and_reopen_does_not_duplicate_migrations() {
        let path = temp_path("migrate");
        remove_database(&path);

        {
            let db = TaskDatabase::open(&path).expect("open new database");
            let conn = db.connection();
            let version: i64 = conn
                .query_row("SELECT MAX(version) FROM schema_migrations", [], |row| {
                    row.get(0)
                })
                .unwrap();
            assert_eq!(version, 1);
            let table_count: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' \
                     AND name IN ('tasks', 'task_attempts', 'task_events', 'operations')",
                    [],
                    |row| row.get(0),
                )
                .unwrap();
            assert_eq!(table_count, 4);
            let foreign_keys: i64 = conn
                .query_row("PRAGMA foreign_keys", [], |row| row.get(0))
                .unwrap();
            assert_eq!(foreign_keys, 1);
            let busy_timeout: i64 = conn
                .query_row("PRAGMA busy_timeout", [], |row| row.get(0))
                .unwrap();
            assert!(busy_timeout >= 5_000);
            let journal_mode: String = conn
                .query_row("PRAGMA journal_mode", [], |row| row.get(0))
                .unwrap();
            assert_eq!(journal_mode.to_ascii_lowercase(), "wal");
        }

        let reopened = TaskDatabase::open(&path).expect("reopen database");
        let migration_count: i64 = reopened
            .connection()
            .query_row("SELECT COUNT(*) FROM schema_migrations", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(migration_count, 1);
        drop(reopened);
        remove_database(&path);
    }

    #[test]
    fn corrupt_database_is_reported_without_deleting_the_file() {
        let path = temp_path("corrupt");
        remove_database(&path);
        std::fs::write(&path, b"this is not a sqlite database").unwrap();

        let error = open_error(&path);
        assert_eq!(error.code(), "TASK_STORE_CORRUPT");
        assert!(
            path.exists(),
            "database file must not be deleted automatically"
        );
        remove_database(&path);
    }

    #[test]
    fn unavailable_parent_returns_stable_error() {
        let blocker = temp_path("blocker");
        let _ = std::fs::remove_file(&blocker);
        std::fs::write(&blocker, b"not a directory").unwrap();
        let path = blocker.join("nested").join("tasks.sqlite3");

        let error = open_error(&path);
        assert_eq!(error.code(), "TASK_STORE_UNAVAILABLE");
        let _ = std::fs::remove_file(&blocker);
    }
}
