use std::sync::{Arc, Barrier};

use crate::task_core::events::list_events;
use crate::task_core::planner::mock_plan;
use crate::task_core::repository::get_task;
use crate::task_core::status::TaskStatus;
use crate::task_core::test_support::{cleanup_database, temp_database_path};
use crate::task_core::{EscalationInput, TaskDatabase, TaskService};

fn service(label: &str) -> (Arc<TaskDatabase>, TaskService, std::path::PathBuf) {
    let path = temp_database_path(label);
    let db = Arc::new(TaskDatabase::open(&path).unwrap());
    let service = TaskService::new(Arc::clone(&db));
    (db, service, path)
}

fn input(message_id: &str) -> EscalationInput {
    EscalationInput {
        session_id: "session-1".into(),
        message_id: message_id.into(),
        module_version: "v1".into(),
        project_id: None,
        mode: "workbench".into(),
    }
}

#[test]
fn preflight_moves_draft_to_queued_and_is_idempotent() {
    let (db, service, path) = service("preflight");
    let task = service.create_or_get(input("message-preflight")).unwrap().0;
    assert_eq!(task.status, TaskStatus::Draft);

    let queued = service.start_preflight(&task.task_id).unwrap();
    assert_eq!(queued.status, TaskStatus::Queued);
    let event_count = service.events(&task.task_id).unwrap().len();
    assert!(event_count >= 3);

    let again = service.start_preflight(&task.task_id).unwrap();
    assert_eq!(again.status, TaskStatus::Queued);
    assert_eq!(service.events(&task.task_id).unwrap().len(), event_count);
    drop(service);
    drop(db);
    cleanup_database(&path);
}

#[test]
fn preflight_advances_an_existing_preflight_task() {
    let (db, service, path) = service("preflight-existing");
    let task = service.create_or_get(input("message-existing")).unwrap().0;
    service
        .transition(&task.task_id, TaskStatus::Preflight, None)
        .unwrap();
    let queued = service.start_preflight(&task.task_id).unwrap();
    assert_eq!(queued.status, TaskStatus::Queued);
    drop(service);
    drop(db);
    cleanup_database(&path);
}

#[test]
fn waiting_approval_can_be_cancelled_without_executor() {
    let (db, service, path) = service("cancel-waiting");
    let task = service.create_or_get(input("message-waiting")).unwrap().0;
    service.start_preflight(&task.task_id).unwrap();
    service
        .transition(&task.task_id, TaskStatus::Running, None)
        .unwrap();
    service
        .transition(&task.task_id, TaskStatus::WaitingApproval, None)
        .unwrap();
    let cancelled = service.request_cancel(&task.task_id).unwrap();
    assert_eq!(cancelled.status, TaskStatus::Cancelled);
    drop(service);
    drop(db);
    cleanup_database(&path);
}

#[test]
fn preflight_rejects_cancelled_task() {
    let (db, service, path) = service("preflight-cancelled");
    let task = service.create_or_get(input("message-cancelled")).unwrap().0;
    service.request_cancel(&task.task_id).unwrap();
    assert_eq!(
        service.start_preflight(&task.task_id).unwrap_err().code(),
        "TASK_INVALID_TRANSITION"
    );
    drop(service);
    drop(db);
    cleanup_database(&path);
}

#[test]
fn plan_is_recorded_only_for_queued_tasks() {
    let (db, service, path) = service("plan-record");
    let task = service.create_or_get(input("message-plan")).unwrap().0;
    let plan = mock_plan(&task, "把立方体复制 5 个").unwrap();
    assert_eq!(
        service.record_plan(&task.task_id, &plan).unwrap_err().code(),
        "TASK_INVALID_TRANSITION"
    );

    service.start_preflight(&task.task_id).unwrap();
    service.record_plan(&task.task_id, &plan).unwrap();
    assert_eq!(
        service.latest_plan(&task.task_id).unwrap().unwrap().steps.len(),
        2
    );
    let events = service.events(&task.task_id).unwrap();
    assert_eq!(events.last().unwrap().kind, "PLAN_READY");
    assert_eq!(
        events.last().unwrap().payload["steps"][1]["safety"],
        "write"
    );
    drop(service);
    drop(db);
    cleanup_database(&path);
}

#[test]
fn ambiguous_idempotency_strings_do_not_cross_sessions() {
    let (db, service, path) = service("idempotency-sessions");
    let first = EscalationInput {
        session_id: "a:b".into(),
        message_id: "c".into(),
        module_version: "v1".into(),
        project_id: None,
        mode: "workbench".into(),
    };
    let second = EscalationInput {
        session_id: "a".into(),
        message_id: "b:c".into(),
        module_version: "v1".into(),
        project_id: None,
        mode: "workbench".into(),
    };
    let first_task = service.create_or_get(first).unwrap().0;
    let second_task = service.create_or_get(second).unwrap().0;
    assert_ne!(first_task.task_id, second_task.task_id);
    drop(service);
    drop(db);
    cleanup_database(&path);
}

#[test]
fn repeated_escalation_returns_same_task() {
    let (db, service, path) = service("idempotent");
    let first = service.create_or_get(input("message-1")).unwrap();
    let second = service.create_or_get(input("message-1")).unwrap();
    assert!(first.1);
    assert!(!second.1);
    assert_eq!(first.0.task_id, second.0.task_id);
    assert_eq!(service.list_by_session("session-1").unwrap().len(), 1);

    let other = service.create_or_get(input("message-2")).unwrap();
    assert!(other.1);
    assert_ne!(first.0.task_id, other.0.task_id);
    drop(service);
    drop(db);
    cleanup_database(&path);
}

#[test]
fn concurrent_escalations_create_only_one_task() {
    let (db, service, path) = service("concurrent");
    let service = Arc::new(service);
    let barrier = Arc::new(Barrier::new(6));
    let mut handles = Vec::new();
    for _ in 0..6 {
        let service = Arc::clone(&service);
        let barrier = Arc::clone(&barrier);
        handles.push(std::thread::spawn(move || {
            barrier.wait();
            service
                .create_or_get(input("message-concurrent"))
                .unwrap()
                .0
                .task_id
        }));
    }
    let ids: Vec<String> = handles
        .into_iter()
        .map(|handle| handle.join().unwrap())
        .collect();
    assert!(ids.iter().all(|id| id == &ids[0]));
    assert_eq!(service.list_by_session("session-1").unwrap().len(), 1);
    drop(service);
    drop(db);
    cleanup_database(&path);
}

#[test]
fn draft_cancel_completes_without_an_executor() {
    let (db, service, path) = service("draft-cancel");
    let (task, _) = service
        .create_or_get(input("message-draft-cancel"))
        .unwrap();
    let cancelled = service.request_cancel(&task.task_id).unwrap();
    assert_eq!(cancelled.status, TaskStatus::Cancelled);
    drop(service);
    drop(db);
    cleanup_database(&path);
}

#[test]
fn cancellation_requires_confirmation_and_terminal_state_rejects_events() {
    let (db, service, path) = service("cancel");
    let (task, _) = service.create_or_get(input("message-cancel")).unwrap();
    let task_id = task.task_id;
    service
        .transition(&task_id, TaskStatus::Preflight, None)
        .unwrap();
    service
        .transition(&task_id, TaskStatus::Queued, None)
        .unwrap();
    service
        .transition(&task_id, TaskStatus::Running, None)
        .unwrap();
    service.request_cancel(&task_id).unwrap();
    let error = service.confirm_cancelled(&task_id, false).unwrap_err();
    assert_eq!(error.code(), "TASK_INVALID_TRANSITION");
    let cancelled = service.confirm_cancelled(&task_id, true).unwrap();
    assert_eq!(cancelled.status, TaskStatus::Cancelled);
    assert!(service
        .transition(&task_id, TaskStatus::Running, None)
        .is_err());
    drop(service);
    drop(db);
    cleanup_database(&path);
}

#[test]
fn retry_creates_new_attempt_and_keeps_old_events() {
    let (db, service, path) = service("retry");
    let (task, _) = service.create_or_get(input("message-retry")).unwrap();
    let task_id = task.task_id;
    for status in [
        TaskStatus::Preflight,
        TaskStatus::Queued,
        TaskStatus::Running,
        TaskStatus::Failed,
    ] {
        service.transition(&task_id, status, None).unwrap();
    }
    let old_attempt = get_task(&db, &task_id).unwrap().attempt_id;
    let old_event_count = list_events(&db, &task_id).unwrap().len();

    let retried = service.retry(&task_id).unwrap();
    assert_eq!(retried.status, TaskStatus::Draft);
    assert_ne!(retried.attempt_id, old_attempt);
    assert!(list_events(&db, &task_id).unwrap().len() > old_event_count);

    let running = service.create_or_get(input("message-running")).unwrap().0;
    service
        .transition(&running.task_id, TaskStatus::Preflight, None)
        .unwrap();
    assert!(service.retry(&running.task_id).is_err());
    drop(service);
    drop(db);
    cleanup_database(&path);
}

#[test]
fn restart_recovery_marks_unfinished_task_interrupted_without_success() {
    let (db, service, path) = service("recovery");
    let (task, _) = service.create_or_get(input("message-recovery")).unwrap();
    let task_id = task.task_id;
    service
        .transition(&task_id, TaskStatus::Preflight, None)
        .unwrap();
    service
        .transition(&task_id, TaskStatus::Queued, None)
        .unwrap();

    let recovered = service.recover_after_restart().unwrap();
    assert_eq!(recovered.len(), 1);
    assert_eq!(recovered[0].status, TaskStatus::Interrupted);
    let events = list_events(&db, &task_id).unwrap();
    assert!(events
        .iter()
        .any(|event| event.payload["reason"] == "RESTART_NO_EXECUTOR"));
    assert!(service.recover_after_restart().unwrap().is_empty());
    drop(service);
    drop(db);
    cleanup_database(&path);
}
