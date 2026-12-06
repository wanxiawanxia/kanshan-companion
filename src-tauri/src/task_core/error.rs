use rusqlite::ErrorCode;

use crate::error::AppError;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TaskErrorCode {
    StoreUnavailable,
    StoreCorrupt,
    MigrationFailed,
    Busy,
}

impl TaskErrorCode {
    pub fn stable_code(self) -> &'static str {
        match self {
            Self::StoreUnavailable => "TASK_STORE_UNAVAILABLE",
            Self::StoreCorrupt => "TASK_STORE_CORRUPT",
            Self::MigrationFailed => "TASK_MIGRATION_FAILED",
            Self::Busy => "TASK_DB_BUSY",
        }
    }

    fn user_message(self) -> &'static str {
        match self {
            Self::StoreUnavailable => "任务数据库无法打开，请检查本机磁盘和权限",
            Self::StoreCorrupt => "任务数据库已损坏，应用不会自动删除该文件",
            Self::MigrationFailed => "任务数据库迁移失败，请备份数据后检查版本",
            Self::Busy => "任务数据库正忙，请稍后重试",
        }
    }
}

#[derive(Debug, Clone)]
pub struct TaskError {
    code: TaskErrorCode,
}

impl TaskError {
    pub fn new(code: TaskErrorCode) -> Self {
        Self { code }
    }

    pub fn code(&self) -> &'static str {
        self.code.stable_code()
    }

    pub fn unavailable() -> Self {
        Self::new(TaskErrorCode::StoreUnavailable)
    }

    pub fn migration_failed() -> Self {
        Self::new(TaskErrorCode::MigrationFailed)
    }
}

impl From<rusqlite::Error> for TaskError {
    fn from(error: rusqlite::Error) -> Self {
        let code = match error {
            rusqlite::Error::SqliteFailure(failure, _) => match failure.code {
                ErrorCode::DatabaseCorrupt | ErrorCode::NotADatabase => TaskErrorCode::StoreCorrupt,
                ErrorCode::DatabaseBusy | ErrorCode::DatabaseLocked => TaskErrorCode::Busy,
                _ => TaskErrorCode::StoreUnavailable,
            },
            _ => TaskErrorCode::StoreUnavailable,
        };
        Self::new(code)
    }
}

impl From<TaskError> for AppError {
    fn from(error: TaskError) -> Self {
        AppError::new(error.code(), error.code.user_message())
    }
}

pub type TaskResult<T> = Result<T, TaskError>;
