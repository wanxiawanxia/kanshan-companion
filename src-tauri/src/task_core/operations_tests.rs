use std::sync::Arc;

use crate::task_core::operations::{
    get_operation, list_operation_events, prepare_operation, recover_executing_operations,
    transition_operation, NewOperation, OperationState,
};
use crate::task_core::repository::TaskRecord;
use crate::task_core::test_support::{cleanup_database, temp_database_path};
use crate::task_core::{EscalationInput, TaskDatabase, TaskService};

fn setup(label: &str) -> (Arc<TaskDatabase>, TaskRecord, std::path::PathBuf) {
    let path = temp_database_path(label);
    let db = Arc::new(TaskDatabase::open(&path).unwrap());
    let service = TaskService::new(Arc::clone(&db));
    let task = service
        .create_or_get(EscalationInput {
            session_id: "main".into(),
            message_id: format!("message-{label}"),
            module_version: "v1".into(),
            project_id: None,
            mode: "workbench".into(),
        })
        .unwrap()
        .0;
    drop(service);
    (db, task, path)
}

fn new_operation(task: &TaskRecord) -> NewOperation {
    NewOperation {
        operation_id: format!("op-{}", task.task_id),
        task_id: task.task_id.clone(),
        attempt_id: task.attempt_id.clone(),
        server_id: Some("mock".into()),
        tool_name: "write_scene".into(),
        arguments_hash: "a".repeat(64),
        created_at: "unix-ms:1".into(),
    }
}

#[test]
fn prepare_is_idempotent_and_conflicts_on_changed_tool_or_hash() {
    let (db, task, path) = setup("operation-prepare");
    let first = prepare_operation(&db, new_operation(&task)).unwrap();
    assert!(first.1);
    let second = prepare_operation(&db, new_operation(&task)).unwrap();
    assert!(!second.1);
    assert_eq!(first.0.operation_id, second.0.operation_id);
    assert_eq!(first.0.state, OperationState::Prepared);

    let mut changed = new_operation(&task);
    changed.arguments_hash = "b".repeat(64);
    assert_eq!(
        prepare_operation(&db, changed).unwrap_err().code(),
        "OPERATION_ID_CONFLICT"
    );
    drop(db);
    cleanup_database(&path);
}

#[test]
fn transitions_are_guarded_and_audited_in_order() {
    let (db, task, path) = setup("operation-transition");
    let operation = prepare_operation(&db, new_operation(&task)).unwrap().0;
    let invalid = transition_operation(
        &db,
        &operation.operation_id,
        OperationState::Done,
        "DONE",
        "unix-ms:2",
    );
    assert_eq!(invalid.unwrap_err().code(), "OPERATION_INVALID_TRANSITION");
    transition_operation(
        &db,
        &operation.operation_id,
        OperationState::Executing,
        "STARTED",
        "unix-ms:3",
    )
    .unwrap();
    let done = transition_operation(
        &db,
        &operation.operation_id,
        OperationState::Done,
        "TOOL_DONE",
        "unix-ms:4",
    )
    .unwrap();
    assert_eq!(done.state, OperationState::Done);
    assert_eq!(
        get_operation(&db, &operation.operation_id).unwrap().state,
        OperationState::Done
    );
    let events = list_operation_events(&db, &operation.operation_id).unwrap();
    assert_eq!(events.len(), 3);
    assert_eq!(events[0].state, OperationState::Prepared);
    assert_eq!(events[2].reason_code.as_deref(), Some("TOOL_DONE"));
    drop(db);
    cleanup_database(&path);
}

#[test]
fn restart_marks_executing_operations_unknown_and_is_idempotent() {
    let (db, task, path) = setup("operation-recovery");
    let operation = prepare_operation(&db, new_operation(&task)).unwrap().0;
    transition_operation(
        &db,
        &operation.operation_id,
        OperationState::Executing,
        "STARTED",
        "unix-ms:2",
    )
    .unwrap();

    let recovered = recover_executing_operations(&db, "unix-ms:3").unwrap();
    assert_eq!(recovered.len(), 1);
    assert_eq!(recovered[0].state, OperationState::OutcomeUnknown);
    let events = list_operation_events(&db, &operation.operation_id).unwrap();
    assert_eq!(
        events.last().unwrap().reason_code.as_deref(),
        Some("RESTART_OUTCOME_UNKNOWN")
    );
    assert!(recover_executing_operations(&db, "unix-ms:4")
        .unwrap()
        .is_empty());
    drop(db);
    cleanup_database(&path);
}

#[test]
fn rejects_sensitive_or_unbounded_audit_reason_codes() {
    let (db, task, path) = setup("operation-reason");
    let operation = prepare_operation(&db, new_operation(&task)).unwrap().0;
    let invalid = transition_operation(
        &db,
        &operation.operation_id,
        OperationState::Executing,
        "contains a secret or spaces",
        "unix-ms:2",
    );
    assert_eq!(invalid.unwrap_err().code(), "TASK_INVALID_INPUT");
    let too_long = transition_operation(
        &db,
        &operation.operation_id,
        OperationState::Executing,
        &"A".repeat(65),
        "unix-ms:2",
    );
    assert_eq!(too_long.unwrap_err().code(), "TASK_INVALID_INPUT");
    drop(db);
    cleanup_database(&path);
}
