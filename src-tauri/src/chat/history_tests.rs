use std::sync::Arc;

use crate::chat::history::ChatHistory;
use crate::chat::protocol::{ChatMessage, MAIN_SESSION};
use crate::task_core::test_support::{cleanup_database, temp_database_path};
use crate::task_core::{EscalationInput, TaskDatabase, TaskService};

fn message(
    message_id: &str,
    client_message_id: Option<&str>,
    role: &str,
    text: &str,
    status: &str,
) -> ChatMessage {
    ChatMessage {
        message_id: message_id.into(),
        session_id: MAIN_SESSION.into(),
        client_message_id: client_message_id.map(str::to_string),
        role: role.into(),
        text: text.into(),
        status: status.into(),
        error_code: None,
        created_at: "unix-ms:1".into(),
    }
}

#[test]
fn saves_upserts_and_restores_messages_in_sequence_order() {
    let path = temp_database_path("chat-history");
    let db = Arc::new(TaskDatabase::open(&path).unwrap());
    let history = ChatHistory::new(Arc::clone(&db));

    history
        .save_message(&message("u1", Some("c1"), "user", "hello", "done"), 1)
        .unwrap();
    history
        .save_message(&message("a1", None, "assistant", "hi", "done"), 2)
        .unwrap();
    history
        .save_message(&message("a1", None, "assistant", "hi!", "done"), 2)
        .unwrap();

    let loaded = history.load_session(MAIN_SESSION).unwrap();
    assert_eq!(loaded.messages.len(), 2);
    assert_eq!(loaded.messages[0].client_message_id.as_deref(), Some("c1"));
    assert_eq!(loaded.messages[1].text, "hi!");
    assert_eq!(loaded.last_seq, 2);
    drop(history);
    drop(db);
    cleanup_database(&path);
}

#[test]
fn task_source_message_matches_restored_user_message() {
    let path = temp_database_path("chat-task-link");
    let db = Arc::new(TaskDatabase::open(&path).unwrap());
    let history = ChatHistory::new(Arc::clone(&db));
    let service = TaskService::new(Arc::clone(&db));
    history
        .save_message(
            &message("u1", Some("client-link"), "user", "question", "done"),
            1,
        )
        .unwrap();
    service
        .create_or_get(EscalationInput {
            session_id: MAIN_SESSION.into(),
            message_id: "client-link".into(),
            module_version: "v1".into(),
            project_id: None,
            mode: "workbench".into(),
        })
        .unwrap();
    let loaded = history.load_session(MAIN_SESSION).unwrap();
    let task = service.list_by_session(MAIN_SESSION).unwrap().remove(0);
    assert_eq!(
        loaded.messages[0].client_message_id.as_deref(),
        Some(task.source_client_message_id.as_str())
    );
    drop(history);
    drop(service);
    drop(db);
    cleanup_database(&path);
}

#[test]
fn clear_session_removes_messages_and_sequence() {
    let path = temp_database_path("chat-clear");
    let db = Arc::new(TaskDatabase::open(&path).unwrap());
    let history = ChatHistory::new(Arc::clone(&db));
    history
        .save_message(&message("u1", Some("c1"), "user", "hello", "done"), 1)
        .unwrap();
    history
        .save_message(&message("a1", None, "assistant", "hi", "done"), 2)
        .unwrap();
    history.clear_session(MAIN_SESSION).unwrap();
    let loaded = history.load_session(MAIN_SESSION).unwrap();
    assert!(loaded.messages.is_empty());
    assert_eq!(loaded.last_seq, 0);
    drop(history);
    drop(db);
    cleanup_database(&path);
}

#[test]
fn streaming_messages_are_never_persisted() {
    let path = temp_database_path("chat-streaming");
    let db = Arc::new(TaskDatabase::open(&path).unwrap());
    let history = ChatHistory::new(Arc::clone(&db));
    let error = history
        .save_message(&message("a1", None, "assistant", "", "streaming"), 1)
        .unwrap_err();
    assert_eq!(error.code, "CHAT_HISTORY_UNAVAILABLE");
    assert!(history
        .load_session(MAIN_SESSION)
        .unwrap()
        .messages
        .is_empty());
    drop(history);
    drop(db);
    cleanup_database(&path);
}

#[test]
fn downgrade_of_chat_table_returns_history_unavailable() {
    let path = temp_database_path("chat-history-broken");
    let db = Arc::new(TaskDatabase::open(&path).unwrap());
    let history = ChatHistory::new(Arc::clone(&db));
    db.execute_for_test("DROP TABLE chat_messages");

    let error = history
        .save_message(&message("u1", Some("c1"), "user", "hello", "done"), 1)
        .unwrap_err();
    assert_eq!(error.code, "CHAT_HISTORY_UNAVAILABLE");
    drop(history);
    drop(db);
    cleanup_database(&path);
}
