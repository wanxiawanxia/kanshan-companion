use rusqlite::ErrorCode;

use crate::error::AppError;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TaskErrorCode {
    StoreUnavailable,
    StoreCorrupt,
    MigrationFailed,
    Busy,
    NotFound,
    EventConflict,
    InvalidTransition,
    InvalidInput,
    OperationNotFound,
    OperationConflict,
    OperationInvalidTransition,
}

impl TaskErrorCode {
    pub fn stable_code(self) -> &'static str {
        match self {
            Self::StoreUnavailable => "TASK_STORE_UNAVAILABLE",
            Self::StoreCorrupt => "TASK_STORE_CORRUPT",
            Self::MigrationFailed => "TASK_MIGRATION_FAILED",
            Self::Busy => "TASK_DB_BUSY",
            Self::NotFound => "TASK_NOT_FOUND",
            Self::EventConflict => "TASK_EVENT_CONFLICT",
            Self::InvalidTransition => "TASK_INVALID_TRANSITION",
            Self::InvalidInput => "TASK_INVALID_INPUT",
            Self::OperationNotFound => "OPERATION_NOT_FOUND",
            Self::OperationConflict => "OPERATION_ID_CONFLICT",
            Self::OperationInvalidTransition => "OPERATION_INVALID_TRANSITION",
        }
    }

    fn user_message(self) -> &'static str {
        match self {
            Self::StoreUnavailable => "任务数据库无法打开，请检查本机磁盘和权限",
            Self::StoreCorrupt => "任务数据库已损坏，应用不会自动删除该文件",
            Self::MigrationFailed => "任务数据库迁移失败，请备份数据后检查版本",
            Self::Busy => "任务数据库正忙，请稍后重试",
            Self::NotFound => "任务不存在或无权访问",
            Self::EventConflict => "任务事件序号或标识冲突",
            Self::InvalidTransition => "当前任务状态不允许该操作",
            Self::InvalidInput => "任务参数无效",
            Self::OperationNotFound => "操作记录不存在",
            Self::OperationConflict => "操作身份或参数摘要冲突",
            Self::OperationInvalidTransition => "当前操作状态不允许该操作",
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

    pub fn not_found() -> Self {
        Self::new(TaskErrorCode::NotFound)
    }

    pub fn event_conflict() -> Self {
        Self::new(TaskErrorCode::EventConflict)
    }

    pub fn invalid_transition() -> Self {
        Self::new(TaskErrorCode::InvalidTransition)
    }

    pub fn invalid_input() -> Self {
        Self::new(TaskErrorCode::InvalidInput)
    }

    pub fn operation_not_found() -> Self {
        Self::new(TaskErrorCode::OperationNotFound)
    }

    pub fn operation_conflict() -> Self {
        Self::new(TaskErrorCode::OperationConflict)
    }

    pub fn operation_invalid_transition() -> Self {
        Self::new(TaskErrorCode::OperationInvalidTransition)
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
