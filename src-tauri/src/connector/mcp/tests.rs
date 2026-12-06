use super::approval::ApprovalStore;
use super::config::{load_config, McpConfig, McpServerConfig};
use super::contract::{ToolSafety, ToolView};
use super::host::{validate_arguments, McpHost};
use serde_json::json;
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::time::sleep;

fn args() -> serde_json::Map<String, serde_json::Value> {
    json!({"value": "x"}).as_object().unwrap().clone()
}

#[test]
fn ticket_is_single_use_and_detects_argument_changes() {
    let store = ApprovalStore::new();
    let ticket = store.prepare("mock", "write_scene", args(), 0).unwrap();
    assert_eq!(ticket.expires_at_ms, 60_000);
    assert!(store.consume(&ticket, args(), 1).is_ok());
    let replay = store.consume(&ticket, args(), 2).unwrap_err();
    assert_eq!(replay.code, "OPERATION_REPLAYED");

    let ticket = store.prepare("mock", "write_scene", args(), 0).unwrap();
    let changed = json!({"value": "y"}).as_object().unwrap().clone();
    assert_eq!(
        store.consume(&ticket, changed, 1).unwrap_err().code,
        "ARGS_CHANGED"
    );
}

#[test]
fn expired_ticket_is_rejected() {
    let store = ApprovalStore::new();
    let ticket = store.prepare("mock", "write_scene", args(), 0).unwrap();
    assert_eq!(
        store.consume(&ticket, args(), 60_001).unwrap_err().code,
        "APPROVAL_EXPIRED"
    );
}

fn temp_path(label: &str) -> PathBuf {
    std::env::temp_dir().join(format!("kanshan-mcp-{}-{label}.json", std::process::id()))
}

fn mock_server() -> McpServerConfig {
    let script = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/connector/mcp/tests/mock_server.mjs"
    );
    McpServerConfig {
        id: "mock".into(),
        name: "Mock MCP".into(),
        command: "node".into(),
        args: vec![script.to_string()],
        env: BTreeMap::new(),
        enabled: false,
        allowed_tools: vec![],
    }
}

fn empty_args() -> serde_json::Map<String, serde_json::Value> {
    serde_json::Map::new()
}

fn marker_path(label: &str) -> PathBuf {
    std::env::temp_dir().join(format!(
        "kanshan-mcp-marker-{}-{label}.log",
        std::process::id()
    ))
}

fn marker_text(path: &Path) -> String {
    fs::read_to_string(path).unwrap_or_default()
}

async fn wait_for_marker(path: &Path, needle: &str) -> bool {
    for _ in 0..20 {
        if marker_text(path).contains(needle) {
            return true;
        }
        sleep(Duration::from_millis(100)).await;
    }
    false
}

async fn mock_host(marker: &Path, timeout: Duration) -> McpHost {
    let _ = fs::remove_file(marker);
    let mut server = mock_server();
    server
        .env
        .insert("MCP_MOCK_MARKER".into(), marker.display().to_string());
    let host = McpHost::new(
        McpConfig {
            servers: vec![server],
        },
        None,
        timeout,
        Duration::from_secs(60),
    );
    host.enable("mock").await.unwrap();
    host.set_allowed_tools(
        "mock",
        vec![
            "read_scene".into(),
            "write_scene".into(),
            "unmarked_tool".into(),
            "hang".into(),
            "fail".into(),
            "crash".into(),
            "trigger_tools_change".into(),
            "exit_idle".into(),
            "env_probe".into(),
            "write_then_hang".into(),
        ],
    )
    .await
    .unwrap();
    host
}

#[tokio::test(flavor = "multi_thread")]
async fn enabling_lists_tools_and_whitelist_rejects_unknown_tools() {
    let host = McpHost::new(
        McpConfig {
            servers: vec![mock_server()],
        },
        None,
        Duration::from_secs(2),
        Duration::from_secs(60),
    );
    host.enable("mock").await.unwrap();
    let tools = host.list_tools("mock").await.unwrap();
    assert_eq!(tools.len(), 10);
    assert!(host.list_servers()[0].enabled);
    assert_eq!(host.list_servers()[0].tool_count, 10);
    assert_eq!(
        host.set_allowed_tools("mock", vec!["ghost".into()])
            .await
            .unwrap_err()
            .code,
        "UNKNOWN_TOOL"
    );
    host.disable("mock").await.unwrap();
    assert!(!host.list_servers()[0].enabled);
    assert_eq!(host.list_servers()[0].tool_count, 0);
}

#[tokio::test(flavor = "multi_thread")]
async fn read_only_calls_directly_and_write_requires_one_shot_ticket() {
    let marker = marker_path("calls");
    let host = mock_host(&marker, Duration::from_secs(2)).await;
    let read = host
        .call_tool("mock", "read_scene", empty_args(), None, 0)
        .await
        .unwrap();
    assert!(read.content_text.contains("<script>alert(1)</script>"));
    assert_eq!(
        host.call_tool("mock", "write_scene", args(), None, 0)
            .await
            .unwrap_err()
            .code,
        "APPROVAL_REQUIRED"
    );
    let ticket = host
        .prepare_write("mock", "write_scene", args(), 0)
        .await
        .unwrap();
    assert_eq!(
        host.call_tool("mock", "write_scene", args(), Some(&ticket), 1)
            .await
            .unwrap()
            .content_text,
        "written"
    );
    assert_eq!(
        host.call_tool("mock", "write_scene", args(), Some(&ticket), 2)
            .await
            .unwrap_err()
            .code,
        "OPERATION_REPLAYED"
    );
    assert_eq!(marker_text(&marker).matches("call:write_scene").count(), 1);
    host.disable("mock").await.unwrap();
    let _ = fs::remove_file(marker);
}

#[tokio::test(flavor = "multi_thread")]
async fn write_runtime_links_ticket_to_task_operation_and_cancel() {
    use crate::connector::mcp::McpRuntime;
    use crate::task_core::operations::get_operation;
    use crate::task_core::test_support::{cleanup_database, temp_database_path};
    use crate::task_core::{EscalationInput, TaskDatabase, TaskService};

    let marker = marker_path("runtime-write");
    let host = mock_host(&marker, Duration::from_secs(2)).await;
    let path = temp_database_path("mcp-runtime-write");
    let db = Arc::new(TaskDatabase::open(&path).unwrap());
    let service = TaskService::new(Arc::clone(&db));
    let task = service
        .create_or_get(EscalationInput {
            session_id: "main".into(),
            message_id: "write-runtime".into(),
            module_version: "v1".into(),
            project_id: None,
            mode: "workbench".into(),
        })
        .unwrap()
        .0;
    let runtime = McpRuntime::new(host);

    let preview = runtime
        .prepare_write(
            &service,
            &task.task_id,
            &task.attempt_id,
            "mock",
            "write_scene",
            args(),
        )
        .await
        .unwrap();
    assert!(preview.summary.contains("write_scene"));
    let output = runtime
        .confirm_write(&service, &preview.operation_id, args())
        .await
        .unwrap();
    assert_eq!(output.output.content_text, "written");
    assert_eq!(output.before, json!({"value": ""}));
    assert_eq!(output.after, json!({"value": "x"}));
    assert!(output.restore_available);
    assert_eq!(
        get_operation(&db, &preview.operation_id).unwrap().state,
        crate::task_core::operations::OperationState::Done
    );

    let restore_preview = runtime
        .prepare_restore(&service, &preview.operation_id)
        .await
        .unwrap();
    let restored = runtime
        .confirm_restore(&service, &restore_preview.operation_id)
        .await
        .unwrap();
    assert_eq!(restored.output.content_text, "written");
    assert_eq!(
        get_operation(&db, &preview.operation_id).unwrap().state,
        crate::task_core::operations::OperationState::Undone
    );
    assert_eq!(
        get_operation(&db, &restore_preview.operation_id).unwrap().state,
        crate::task_core::operations::OperationState::Done
    );

    let cancelled = runtime
        .prepare_write(
            &service,
            &task.task_id,
            &task.attempt_id,
            "mock",
            "write_scene",
            args(),
        )
        .await
        .unwrap();
    runtime
        .cancel_write(&service, &cancelled.operation_id)
        .unwrap();
    assert_eq!(
        runtime
            .confirm_write(&service, &cancelled.operation_id, args())
            .await
            .unwrap_err()
            .code,
        "APPROVAL_REQUIRED"
    );
    assert_eq!(
        get_operation(&db, &cancelled.operation_id).unwrap().state,
        crate::task_core::operations::OperationState::Failed
    );

    let hanging = runtime
        .prepare_write(
            &service,
            &task.task_id,
            &task.attempt_id,
            "mock",
            "write_then_hang",
            empty_args(),
        )
        .await
        .unwrap();
    assert_eq!(
        runtime
            .confirm_write(&service, &hanging.operation_id, empty_args())
            .await
            .unwrap_err()
            .code,
        "OUTCOME_UNKNOWN"
    );
    assert_eq!(
        get_operation(&db, &hanging.operation_id).unwrap().state,
        crate::task_core::operations::OperationState::OutcomeUnknown
    );
    drop(runtime);
    drop(service);
    drop(db);
    cleanup_database(&path);
    let _ = fs::remove_file(marker);
}

#[tokio::test(flavor = "multi_thread")]
async fn contracts_expose_identity_schema_source_time_and_safe_preview() {
    let marker = marker_path("contracts");
    let host = mock_host(&marker, Duration::from_secs(2)).await;
    let status = &host.list_servers()[0];
    assert_eq!(status.server_name.as_deref(), Some("t7-mock"));
    assert_eq!(status.server_version.as_deref(), Some("0.1.0"));
    assert_eq!(status.protocol_version.as_deref(), Some("2025-11-25"));
    let tools = host.list_tools("mock").await.unwrap();
    let read = tools.iter().find(|tool| tool.name == "read_scene").unwrap();
    assert_eq!(read.input_schema["additionalProperties"], false);
    assert!(read.output_schema.is_some());
    let write = tools
        .iter()
        .find(|tool| tool.name == "write_scene")
        .unwrap();
    assert!(write.destructive_hint);

    let sentinel = json!({"value": "SENTINEL-ARG-9981"})
        .as_object()
        .unwrap()
        .clone();
    let ticket = host
        .prepare_write("mock", "write_scene", sentinel, 0)
        .await
        .unwrap();
    assert!(ticket.summary.contains("value:string"));
    assert!(ticket.summary.contains("可能破坏"));
    assert!(!ticket.summary.contains("SENTINEL-ARG-9981"));

    let output = host
        .call_tool("mock", "read_scene", empty_args(), None, 0)
        .await
        .unwrap();
    assert_eq!(output.server_id, "mock");
    assert_eq!(output.tool, "read_scene");
    assert!(output.fetched_at_ms > 0);
    host.disable("mock").await.unwrap();
    let _ = fs::remove_file(marker);
}

#[tokio::test(flavor = "multi_thread")]
async fn unmarked_requires_approval_and_invalid_tickets_never_reach_the_server() {
    let marker = marker_path("approval");
    let host = mock_host(&marker, Duration::from_secs(2)).await;
    assert_eq!(
        host.call_tool("mock", "unmarked_tool", args(), None, 0)
            .await
            .unwrap_err()
            .code,
        "APPROVAL_REQUIRED"
    );
    assert_eq!(
        host.prepare_write("mock", "read_scene", empty_args(), 0)
            .await
            .unwrap_err()
            .code,
        "NOT_ALLOWED"
    );
    let expired = host
        .prepare_write("mock", "unmarked_tool", args(), 0)
        .await
        .unwrap();
    assert_eq!(
        host.call_tool("mock", "unmarked_tool", args(), Some(&expired), 61_000)
            .await
            .unwrap_err()
            .code,
        "APPROVAL_EXPIRED"
    );
    let ticket = host
        .prepare_write("mock", "write_scene", args(), 0)
        .await
        .unwrap();
    let changed = json!({"value": "y"}).as_object().unwrap().clone();
    assert_eq!(
        host.call_tool("mock", "write_scene", changed, Some(&ticket), 1)
            .await
            .unwrap_err()
            .code,
        "ARGS_CHANGED"
    );
    assert_eq!(
        host.call_tool("mock", "unmarked_tool", args(), Some(&ticket), 1)
            .await
            .unwrap_err()
            .code,
        "ARGS_CHANGED"
    );
    assert_eq!(marker_text(&marker).matches("call:").count(), 0);
    host.disable("mock").await.unwrap();
    let _ = fs::remove_file(marker);
}

#[tokio::test(flavor = "multi_thread")]
async fn invalid_arguments_are_rejected_before_reaching_the_server() {
    let marker = marker_path("invalid-args");
    let host = mock_host(&marker, Duration::from_secs(2)).await;
    let wrong_type = json!({"value": 123}).as_object().unwrap().clone();
    let missing = serde_json::Map::new();
    let extra = json!({"value": "x", "extra": true})
        .as_object()
        .unwrap()
        .clone();
    for args in [wrong_type, missing, extra] {
        assert_eq!(
            host.prepare_write("mock", "write_scene", args, 0)
                .await
                .unwrap_err()
                .code,
            "INVALID_ARGS"
        );
    }
    let read_extra = json!({"extra": 1}).as_object().unwrap().clone();
    assert_eq!(
        host.call_tool("mock", "read_scene", read_extra, None, 0)
            .await
            .unwrap_err()
            .code,
        "INVALID_ARGS"
    );
    assert_eq!(marker_text(&marker).matches("call:").count(), 0);
    host.disable("mock").await.unwrap();
    let _ = fs::remove_file(marker);
}

#[tokio::test(flavor = "multi_thread")]
async fn whitelist_and_failure_paths_are_enforced() {
    let marker = marker_path("whitelist");
    let host = mock_host(&marker, Duration::from_secs(2)).await;
    let failed = host
        .call_tool("mock", "fail", empty_args(), None, 0)
        .await
        .unwrap();
    assert!(failed.is_error);
    assert_eq!(
        host.call_tool("mock", "ghost", empty_args(), None, 0)
            .await
            .unwrap_err()
            .code,
        "UNKNOWN_TOOL"
    );
    host.set_allowed_tools("mock", vec!["read_scene".into()])
        .await
        .unwrap();
    assert_eq!(
        host.call_tool("mock", "write_scene", args(), None, 0)
            .await
            .unwrap_err()
            .code,
        "NOT_ALLOWED"
    );
    host.disable("mock").await.unwrap();
    let _ = fs::remove_file(marker);
}

#[tokio::test(flavor = "multi_thread")]
async fn timeout_crash_and_disable_cleanup_the_child_process() {
    let marker = marker_path("timeout");
    let host = mock_host(&marker, Duration::from_millis(100)).await;
    assert_eq!(
        host.call_tool("mock", "hang", empty_args(), None, 0)
            .await
            .unwrap_err()
            .code,
        "TIMEOUT"
    );
    assert!(wait_for_marker(&marker, "exit").await);
    assert_eq!(
        host.call_tool("mock", "read_scene", empty_args(), None, 0)
            .await
            .unwrap_err()
            .code,
        "NOT_CONNECTED"
    );
    let _ = fs::remove_file(marker);

    let crash_marker = marker_path("crash");
    let crashed = mock_host(&crash_marker, Duration::from_secs(2)).await;
    assert_eq!(
        crashed
            .call_tool("mock", "crash", empty_args(), None, 0)
            .await
            .unwrap_err()
            .code,
        "UPSTREAM"
    );
    assert!(wait_for_marker(&crash_marker, "exit").await);
    assert_eq!(
        crashed
            .call_tool("mock", "read_scene", empty_args(), None, 0)
            .await
            .unwrap_err()
            .code,
        "NOT_CONNECTED"
    );
    let _ = fs::remove_file(crash_marker);

    let disable_marker = marker_path("disable");
    let second = mock_host(&disable_marker, Duration::from_secs(2)).await;
    second.disable("mock").await.unwrap();
    assert!(wait_for_marker(&disable_marker, "exit").await);
    let _ = fs::remove_file(disable_marker);
}

#[tokio::test(flavor = "multi_thread")]
async fn tools_list_change_fails_closed_without_using_the_old_safety() {
    let marker = marker_path("tools-change");
    let host = mock_host(&marker, Duration::from_secs(2)).await;
    let _ = host
        .call_tool("mock", "trigger_tools_change", empty_args(), None, 0)
        .await;
    for _ in 0..20 {
        if !host.list_servers()[0].enabled {
            break;
        }
        sleep(Duration::from_millis(50)).await;
    }
    let error = host
        .call_tool("mock", "read_scene", empty_args(), None, 1)
        .await
        .unwrap_err();
    assert!(matches!(error.code, "TOOLS_CHANGED" | "NOT_CONNECTED"));
    assert_eq!(marker_text(&marker).matches("call:read_scene").count(), 0);
    let _ = fs::remove_file(marker);
}

#[tokio::test(flavor = "multi_thread")]
async fn startup_that_ignores_initialize_or_tools_list_times_out_and_exits() {
    for mode in ["hang-init", "hang-list"] {
        let marker = marker_path(mode);
        let _ = fs::remove_file(&marker);
        let mut server = mock_server();
        server
            .env
            .insert("MCP_MOCK_MARKER".into(), marker.display().to_string());
        server.env.insert("MCP_MOCK_STARTUP".into(), mode.into());
        let host = McpHost::new(
            McpConfig {
                servers: vec![server],
            },
            None,
            Duration::from_millis(100),
            Duration::from_secs(60),
        );
        let enable = tokio::time::timeout(Duration::from_secs(2), host.enable("mock")).await;
        let error = enable.expect("enable must be bounded").unwrap_err();
        assert_eq!(error.code, "UPSTREAM");
        assert!(!host.list_servers()[0].enabled);
        assert!(wait_for_marker(&marker, "beat").await);
        let beats = marker_text(&marker).matches("beat").count();
        sleep(Duration::from_millis(300)).await;
        assert_eq!(marker_text(&marker).matches("beat").count(), beats);
        let _ = fs::remove_file(marker);
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn child_process_does_not_inherit_unrelated_parent_secrets() {
    let marker = marker_path("env");
    let _ = fs::remove_file(&marker);
    std::env::set_var("MCP_PARENT_PROBE", "parent-leaked");
    let mut server = mock_server();
    server
        .env
        .insert("MCP_MOCK_MARKER".into(), marker.display().to_string());
    server
        .env
        .insert("MCP_CONFIG_PROBE".into(), "configured-ok".into());
    let host = McpHost::new(
        McpConfig {
            servers: vec![server],
        },
        None,
        Duration::from_secs(10),
        Duration::from_secs(60),
    );
    host.enable("mock").await.unwrap();
    host.set_allowed_tools("mock", vec!["env_probe".into()])
        .await
        .unwrap();
    let output = host
        .call_tool("mock", "env_probe", empty_args(), None, 0)
        .await
        .unwrap();
    std::env::remove_var("MCP_PARENT_PROBE");
    assert_eq!(output.content_text, "clean|configured-ok");
    host.disable("mock").await.unwrap();
    let _ = fs::remove_file(marker);
}

#[tokio::test(flavor = "multi_thread")]
async fn in_flight_call_is_cancelled_by_disable() {
    let marker = marker_path("in-flight");
    let host = mock_host(&marker, Duration::from_secs(2)).await;
    let started = Instant::now();
    let (disable, call) = tokio::join!(
        async {
            sleep(Duration::from_millis(50)).await;
            host.disable("mock").await
        },
        host.call_tool("mock", "hang", empty_args(), None, 0)
    );
    disable.unwrap();
    assert_eq!(call.unwrap_err().code, "NOT_CONNECTED");
    assert!(started.elapsed() < Duration::from_secs(1));
    assert!(marker_text(&marker).contains("call:hang"));
    assert!(wait_for_marker(&marker, "exit").await);
    let _ = fs::remove_file(marker);
}

#[tokio::test(flavor = "multi_thread")]
async fn write_timeout_reports_unknown_outcome_and_never_retries() {
    let marker = marker_path("write-unknown");
    let host = mock_host(&marker, Duration::from_millis(100)).await;
    let ticket = host
        .prepare_write("mock", "write_then_hang", empty_args(), 0)
        .await
        .unwrap();
    assert_eq!(
        host.call_tool("mock", "write_then_hang", empty_args(), Some(&ticket), 1)
            .await
            .unwrap_err()
            .code,
        "OUTCOME_UNKNOWN"
    );
    assert_eq!(
        marker_text(&marker).matches("call:write_then_hang").count(),
        1
    );
    sleep(Duration::from_millis(250)).await;
    assert_eq!(
        marker_text(&marker).matches("call:write_then_hang").count(),
        1
    );
    let _ = fs::remove_file(marker);
}

#[tokio::test(flavor = "multi_thread")]
async fn idle_exit_clears_status_and_tools_without_a_call() {
    let marker = marker_path("idle-exit");
    let host = mock_host(&marker, Duration::from_secs(2)).await;
    host.call_tool("mock", "exit_idle", empty_args(), None, 0)
        .await
        .unwrap();
    assert!(wait_for_marker(&marker, "exit").await);
    for _ in 0..20 {
        if !host.list_servers()[0].enabled {
            break;
        }
        sleep(Duration::from_millis(50)).await;
    }
    assert!(!host.list_servers()[0].enabled);
    assert_eq!(host.list_servers()[0].tool_count, 0);
    assert_eq!(
        host.list_tools("mock").await.unwrap_err().code,
        "NOT_CONNECTED"
    );
    let _ = fs::remove_file(marker);
}

#[tokio::test(flavor = "multi_thread")]
async fn stale_and_idle_services_can_be_reenabled() {
    let marker = marker_path("reenable");
    let host = mock_host(&marker, Duration::from_secs(2)).await;
    let _ = host
        .call_tool("mock", "trigger_tools_change", empty_args(), None, 0)
        .await;
    for _ in 0..20 {
        if !host.list_servers()[0].enabled {
            break;
        }
        sleep(Duration::from_millis(50)).await;
    }
    host.enable("mock").await.unwrap();
    assert!(host.list_servers()[0].enabled);
    assert_eq!(host.list_servers()[0].tool_count, 10);
    assert_eq!(host.list_tools("mock").await.unwrap().len(), 10);

    host.call_tool("mock", "exit_idle", empty_args(), None, 0)
        .await
        .unwrap();
    assert!(wait_for_marker(&marker, "exit").await);
    for _ in 0..20 {
        if !host.list_servers()[0].enabled {
            break;
        }
        sleep(Duration::from_millis(50)).await;
    }
    assert!(!host.list_servers()[0].enabled);
    host.enable("mock").await.unwrap();
    assert!(host.list_servers()[0].enabled);
    assert_eq!(host.list_tools("mock").await.unwrap().len(), 10);
    host.disable("mock").await.unwrap();
    let _ = fs::remove_file(marker);
}

#[tokio::test(flavor = "multi_thread")]
async fn write_ticket_does_not_survive_a_new_connection() {
    let marker = marker_path("ticket-generation");
    let host = mock_host(&marker, Duration::from_secs(2)).await;
    let old = host
        .prepare_write("mock", "write_scene", args(), 0)
        .await
        .unwrap();
    let _ = host
        .call_tool("mock", "trigger_tools_change", empty_args(), None, 0)
        .await;
    for _ in 0..20 {
        if !host.list_servers()[0].enabled {
            break;
        }
        sleep(Duration::from_millis(50)).await;
    }
    host.enable("mock").await.unwrap();
    assert!(matches!(
        host.call_tool("mock", "write_scene", args(), Some(&old), 1)
            .await
            .unwrap_err()
            .code,
        "ARGS_CHANGED" | "OPERATION_REPLAYED"
    ));
    assert_eq!(marker_text(&marker).matches("call:write_scene").count(), 0);

    let second = host
        .prepare_write("mock", "write_scene", args(), 0)
        .await
        .unwrap();
    host.disable("mock").await.unwrap();
    host.enable("mock").await.unwrap();
    assert!(matches!(
        host.call_tool("mock", "write_scene", args(), Some(&second), 1)
            .await
            .unwrap_err()
            .code,
        "ARGS_CHANGED" | "OPERATION_REPLAYED"
    ));
    assert_eq!(marker_text(&marker).matches("call:write_scene").count(), 0);
    host.disable("mock").await.unwrap();
    let _ = fs::remove_file(marker);
}

#[tokio::test(flavor = "multi_thread")]
async fn hung_startup_of_one_server_does_not_block_another() {
    let hang_marker = marker_path("multi-hang");
    let ok_marker = marker_path("multi-ok");
    let _ = fs::remove_file(&hang_marker);
    let _ = fs::remove_file(&ok_marker);
    let mut hanging = mock_server();
    hanging.id = "hanging".into();
    hanging
        .env
        .insert("MCP_MOCK_MARKER".into(), hang_marker.display().to_string());
    hanging
        .env
        .insert("MCP_MOCK_STARTUP".into(), "hang-init".into());
    let mut healthy = mock_server();
    healthy.id = "healthy".into();
    healthy
        .env
        .insert("MCP_MOCK_MARKER".into(), ok_marker.display().to_string());
    let host = Arc::new(McpHost::new(
        McpConfig {
            servers: vec![hanging, healthy],
        },
        None,
        Duration::from_secs(2),
        Duration::from_secs(60),
    ));
    let starter = {
        let host = host.clone();
        tokio::spawn(async move { host.enable("hanging").await })
    };
    sleep(Duration::from_millis(50)).await;
    let started = Instant::now();
    host.enable("healthy").await.unwrap();
    assert!(started.elapsed() < Duration::from_secs(1));
    assert!(host.list_servers()[1].enabled);
    host.disable("healthy").await.unwrap();
    let hung = tokio::time::timeout(Duration::from_secs(4), starter)
        .await
        .expect("hung startup must be bounded")
        .unwrap();
    assert_eq!(hung.unwrap_err().code, "UPSTREAM");
    assert!(wait_for_marker(&hang_marker, "beat").await);
    let _ = fs::remove_file(hang_marker);
    let _ = fs::remove_file(ok_marker);
}

#[tokio::test(flavor = "multi_thread")]
async fn missing_executable_is_reported_and_stays_disconnected() {
    let mut broken = mock_server();
    broken.id = "broken".into();
    broken.command = "kanshan-command-that-does-not-exist".into();
    let host = McpHost::new(
        McpConfig {
            servers: vec![broken],
        },
        None,
        Duration::from_secs(2),
        Duration::from_secs(60),
    );
    assert_eq!(host.enable("broken").await.unwrap_err().code, "UPSTREAM");
    assert!(!host.list_servers()[0].enabled);
    assert_eq!(
        host.call_tool("broken", "read_scene", empty_args(), None, 0)
            .await
            .unwrap_err()
            .code,
        "NOT_CONNECTED"
    );
}

#[test]
fn top_level_argument_validation_handles_required_patterns_and_integers() {
    let view = |schema: serde_json::Value| ToolView {
        name: "tool".into(),
        title: None,
        description: None,
        input_schema: schema,
        output_schema: None,
        destructive_hint: false,
        safety: ToolSafety::ReadOnly,
    };
    let required_without_properties = view(json!({
        "type": "object",
        "required": ["value"]
    }));
    assert_eq!(
        validate_arguments(&required_without_properties, &serde_json::Map::new())
            .unwrap_err()
            .code,
        "INVALID_ARGS"
    );
    assert!(validate_arguments(
        &required_without_properties,
        json!({"value": "x"}).as_object().unwrap()
    )
    .is_ok());

    let pattern = view(json!({
        "type": "object",
        "properties": {},
        "patternProperties": {"^file_": {"type": "string"}},
        "additionalProperties": false
    }));
    assert!(validate_arguments(&pattern, json!({"file_path": "x"}).as_object().unwrap()).is_ok());

    let integer = view(json!({
        "type": "object",
        "properties": {"value": {"type": "integer"}},
        "additionalProperties": false
    }));
    assert!(validate_arguments(&integer, json!({"value": 1.0}).as_object().unwrap()).is_ok());
}

#[test]
fn approval_store_uses_the_configured_ttl() {
    let store = ApprovalStore::with_ttl(Duration::from_millis(25));
    let ticket = store.prepare("mock", "write_scene", args(), 10).unwrap();
    assert_eq!(ticket.expires_at_ms, 35);
}

#[test]
fn rejects_duplicate_and_invalid_server_config() {
    let path = temp_path("config-invalid");
    fs::write(&path, r#"{"servers":[
      {"id":"dup","name":"A","command":"node","args":[],"env":{},"enabled":false,"allowed_tools":[]},
      {"id":"dup","name":"B","command":"node","args":[],"env":{},"enabled":false,"allowed_tools":[]}
    ]}"#).unwrap();
    let error = load_config(&path).unwrap_err();
    assert_eq!(error.code, "INVALID_CONFIG");
    let _ = fs::remove_file(path);
}

#[test]
fn loads_disabled_server_with_empty_whitelist() {
    let path = temp_path("config-ok");
    fs::write(
        &path,
        r#"{"servers":[{
      "id":"mock","name":"Mock","command":"node","args":["mock.mjs"],
      "env":{"MOCK_MODE":"normal"},"enabled":false,"allowed_tools":[]
    }]}"#,
    )
    .unwrap();
    let config = load_config(&path).unwrap();
    assert_eq!(config.servers[0].id, "mock");
    assert!(!config.servers[0].enabled);
    assert!(config.servers[0].allowed_tools.is_empty());
    let _ = fs::remove_file(path);
}

#[test]
fn missing_config_file_is_an_empty_config() {
    let path = temp_path("missing");
    let _ = fs::remove_file(&path);
    let config = load_config(&path).unwrap();
    assert!(config.servers.is_empty());
}
