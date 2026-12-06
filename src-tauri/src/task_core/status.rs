#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TaskStatus {
    Draft,
    Preflight,
    Queued,
    Running,
    WaitingApproval,
    Succeeded,
    Failed,
    Cancelling,
    Cancelled,
    Interrupted,
}

impl TaskStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Draft => "DRAFT",
            Self::Preflight => "PREFLIGHT",
            Self::Queued => "QUEUED",
            Self::Running => "RUNNING",
            Self::WaitingApproval => "WAITING_APPROVAL",
            Self::Succeeded => "SUCCEEDED",
            Self::Failed => "FAILED",
            Self::Cancelling => "CANCELLING",
            Self::Cancelled => "CANCELLED",
            Self::Interrupted => "INTERRUPTED",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        Some(match value {
            "DRAFT" => Self::Draft,
            "PREFLIGHT" => Self::Preflight,
            "QUEUED" => Self::Queued,
            "RUNNING" => Self::Running,
            "WAITING_APPROVAL" => Self::WaitingApproval,
            "SUCCEEDED" => Self::Succeeded,
            "FAILED" => Self::Failed,
            "CANCELLING" => Self::Cancelling,
            "CANCELLED" => Self::Cancelled,
            "INTERRUPTED" => Self::Interrupted,
            _ => return None,
        })
    }
}

pub const TERMINAL_STATUSES: [TaskStatus; 4] = [
    TaskStatus::Succeeded,
    TaskStatus::Failed,
    TaskStatus::Cancelled,
    TaskStatus::Interrupted,
];

pub fn is_terminal(status: TaskStatus) -> bool {
    TERMINAL_STATUSES.contains(&status)
}

pub fn can_transition(from: TaskStatus, to: TaskStatus, confirmed_stopped: Option<bool>) -> bool {
    if is_terminal(from) {
        return false;
    }
    if to == TaskStatus::Cancelled {
        return from == TaskStatus::Cancelling && confirmed_stopped == Some(true);
    }
    if to == TaskStatus::Cancelling || to == TaskStatus::Interrupted {
        return true;
    }
    matches!(
        (from, to),
        (TaskStatus::Draft, TaskStatus::Preflight)
            | (TaskStatus::Preflight, TaskStatus::Queued)
            | (TaskStatus::Preflight, TaskStatus::Draft)
            | (TaskStatus::Preflight, TaskStatus::Failed)
            | (TaskStatus::Queued, TaskStatus::Running)
            | (TaskStatus::Running, TaskStatus::WaitingApproval)
            | (TaskStatus::WaitingApproval, TaskStatus::Running)
            | (TaskStatus::Running, TaskStatus::Succeeded)
            | (TaskStatus::Running, TaskStatus::Failed)
            | (TaskStatus::WaitingApproval, TaskStatus::Failed)
    )
}

#[cfg(test)]
mod tests {
    use super::{can_transition, is_terminal, TaskStatus};

    #[test]
    fn allows_the_frozen_happy_path_and_approval_round_trip() {
        assert!(can_transition(
            TaskStatus::Draft,
            TaskStatus::Preflight,
            None
        ));
        assert!(can_transition(
            TaskStatus::Preflight,
            TaskStatus::Queued,
            None
        ));
        assert!(can_transition(
            TaskStatus::Queued,
            TaskStatus::Running,
            None
        ));
        assert!(can_transition(
            TaskStatus::Running,
            TaskStatus::WaitingApproval,
            None
        ));
        assert!(can_transition(
            TaskStatus::WaitingApproval,
            TaskStatus::Running,
            None
        ));
        assert!(can_transition(
            TaskStatus::Running,
            TaskStatus::Succeeded,
            None
        ));
    }

    #[test]
    fn terminal_statuses_reject_late_transitions() {
        for status in [
            TaskStatus::Succeeded,
            TaskStatus::Failed,
            TaskStatus::Cancelled,
            TaskStatus::Interrupted,
        ] {
            assert!(is_terminal(status));
            assert!(!can_transition(status, TaskStatus::Running, None));
        }
    }

    #[test]
    fn cancelled_requires_confirmed_stop_but_cancelling_is_direct() {
        assert!(can_transition(
            TaskStatus::Running,
            TaskStatus::Cancelling,
            None
        ));
        assert!(!can_transition(
            TaskStatus::Cancelling,
            TaskStatus::Cancelled,
            None
        ));
        assert!(!can_transition(
            TaskStatus::Cancelling,
            TaskStatus::Cancelled,
            Some(false)
        ));
        assert!(can_transition(
            TaskStatus::Cancelling,
            TaskStatus::Cancelled,
            Some(true)
        ));
    }

    #[test]
    fn rejects_skipping_preflight_and_invalid_retry_transition() {
        assert!(!can_transition(
            TaskStatus::Draft,
            TaskStatus::Running,
            None
        ));
        assert!(!can_transition(TaskStatus::Failed, TaskStatus::Draft, None));
    }
}
