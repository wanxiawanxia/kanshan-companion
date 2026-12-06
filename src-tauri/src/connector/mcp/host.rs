use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use rmcp::model::{
    CallToolRequestParams, ClientCapabilities, ClientConfig, Implementation, ProtocolVersion, Tool,
};
use rmcp::service::{ClientCacheConfig, NotificationContext, RoleClient, RunningService};
use rmcp::transport::TokioChildProcess;
use rmcp::{ClientHandler, ServiceExt};

const STARTUP_TIMEOUT_FLOOR: Duration = Duration::from_millis(500);
const INHERITED_ENV: [&str; 6] = [
    "PATH",
    "SystemRoot",
    "PATHEXT",
    "SYSTEMDRIVE",
    "TEMP",
    "TMP",
];

use super::approval::{ApprovalStore, ApprovalTicket};
use super::config::{save_config, McpConfig, McpServerConfig};
use super::contract::{McpError, ToolCallOutput, ToolSafety, ToolView};

fn tool_view(tool: &Tool) -> ToolView {
    let annotations = tool.annotations.as_ref();
    let safety = match annotations.and_then(|a| a.read_only_hint) {
        Some(true) => ToolSafety::ReadOnly,
        _ => ToolSafety::Write,
    };
    ToolView {
        name: tool.name.to_string(),
        title: tool.title.clone(),
        description: tool.description.as_ref().map(|value| value.to_string()),
        input_schema: serde_json::Value::Object((*tool.input_schema).clone()),
        output_schema: tool
            .output_schema
            .as_ref()
            .map(|schema| serde_json::Value::Object((**schema).clone())),
        destructive_hint: safety == ToolSafety::Write
            && annotations.and_then(|a| a.destructive_hint) != Some(false),
        safety,
    }
}

pub(super) fn validate_arguments(
    view: &ToolView,
    args: &serde_json::Map<String, serde_json::Value>,
) -> Result<(), McpError> {
    let schema = &view.input_schema;
    let properties = schema.get("properties").and_then(|value| value.as_object());
    if let Some(required) = schema.get("required").and_then(|value| value.as_array()) {
        for name in required.iter().filter_map(|value| value.as_str()) {
            if !args.contains_key(name) {
                return Err(McpError::new("INVALID_ARGS", "参数不符合工具声明"));
            }
        }
    }
    let patterns_are_unverifiable = schema
        .get("patternProperties")
        .and_then(|value| value.as_object())
        .is_some_and(|patterns| !patterns.is_empty());
    if schema.get("additionalProperties") == Some(&serde_json::Value::Bool(false))
        && !patterns_are_unverifiable
        && args
            .keys()
            .any(|name| !properties.is_some_and(|properties| properties.contains_key(name)))
    {
        return Err(McpError::new("INVALID_ARGS", "参数不符合工具声明"));
    }
    for (name, value) in args {
        let Some(property) = properties.and_then(|properties| properties.get(name)) else {
            continue;
        };
        if let Some(types) = property.get("type") {
            if !schema_type_matches(types, value) {
                return Err(McpError::new("INVALID_ARGS", "参数不符合工具声明"));
            }
        }
    }
    Ok(())
}

fn schema_type_matches(schema_type: &serde_json::Value, value: &serde_json::Value) -> bool {
    let matches = |expected: &str| match expected {
        "null" => value.is_null(),
        "boolean" => value.is_boolean(),
        "number" => value.is_number(),
        "integer" => {
            value.as_i64().is_some()
                || value.as_u64().is_some()
                || value.as_f64().is_some_and(|number| number.fract() == 0.0)
        }
        "string" => value.is_string(),
        "array" => value.is_array(),
        "object" => value.is_object(),
        _ => true,
    };
    match schema_type {
        serde_json::Value::String(expected) => matches(expected),
        serde_json::Value::Array(expected) => expected
            .iter()
            .filter_map(|entry| entry.as_str())
            .any(matches),
        _ => true,
    }
}

fn unix_millis_now() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|elapsed| elapsed.as_millis() as u64)
        .unwrap_or(0)
}

#[derive(Clone)]
struct HostClient {
    config: ClientConfig,
    tools_dirty: Arc<AtomicBool>,
}

impl ClientHandler for HostClient {
    fn get_info(&self) -> ClientConfig {
        self.config.clone()
    }

    async fn on_tool_list_changed(&self, _context: NotificationContext<RoleClient>) {
        self.tools_dirty.store(true, Ordering::SeqCst);
    }
}

struct RunningServer {
    client: RunningService<RoleClient, HostClient>,
    tools: Vec<ToolView>,
    server_name: Option<String>,
    server_version: Option<String>,
    protocol_version: Option<String>,
    tools_dirty: Arc<AtomicBool>,
    generation: u64,
    lifecycle: Arc<tokio::sync::Mutex<()>>,
}

impl RunningServer {
    fn is_active(&self) -> bool {
        self.stale_error().is_none()
    }

    fn stale_error(&self) -> Option<McpError> {
        if self.tools_dirty.load(Ordering::SeqCst) {
            Some(McpError::new(
                "TOOLS_CHANGED",
                "工具清单已变化，请重新启用并核对",
            ))
        } else if self.client.is_closed() || self.client.is_transport_closed() {
            Some(McpError::new("NOT_CONNECTED", "本地服务未连接"))
        } else {
            None
        }
    }
}

#[derive(Debug, Clone, serde::Serialize, PartialEq, Eq)]
pub struct ServerStatus {
    pub id: String,
    pub name: String,
    pub server_name: Option<String>,
    pub server_version: Option<String>,
    pub protocol_version: Option<String>,
    pub enabled: bool,
    pub tool_count: usize,
}

pub struct McpHost {
    config: Mutex<Vec<McpServerConfig>>,
    config_path: Option<PathBuf>,
    running: tokio::sync::Mutex<HashMap<String, RunningServer>>,
    lifecycle: Mutex<HashMap<String, Arc<tokio::sync::Mutex<()>>>>,
    next_generation: AtomicU64,
    call_timeout: Duration,
    approvals: ApprovalStore,
}

impl McpHost {
    pub fn new(
        config: McpConfig,
        config_path: Option<PathBuf>,
        call_timeout: Duration,
        approval_ttl: Duration,
    ) -> Self {
        Self {
            config: Mutex::new(config.servers),
            config_path,
            running: tokio::sync::Mutex::new(HashMap::new()),
            lifecycle: Mutex::new(HashMap::new()),
            next_generation: AtomicU64::new(1),
            call_timeout,
            approvals: ApprovalStore::with_ttl(approval_ttl),
        }
    }

    pub async fn enable(&self, server_id: &str) -> Result<(), McpError> {
        let gate = self.lifecycle_gate(server_id);
        let _start = gate.lock().await;
        let server = self.server(server_id)?;
        let stale = {
            let mut running = self.running.lock().await;
            match running.get(server_id) {
                Some(existing) if existing.is_active() => return Ok(()),
                Some(_) => running.remove(server_id),
                None => None,
            }
        };
        if let Some(mut stale) = stale {
            if !self.approvals.clear_server(server_id) {
                tracing::warn!(server_id, "MCP 旧授权清理失败");
            }
            let _ = stale
                .client
                .close_with_timeout(Duration::from_secs(3))
                .await;
        }

        let mut command = tokio::process::Command::new(&server.command);
        command.args(&server.args).env_clear().kill_on_drop(true);
        for key in INHERITED_ENV {
            if let Some(value) = std::env::var_os(key) {
                command.env(key, value);
            }
        }
        command.envs(&server.env);
        let (transport, _stderr) = TokioChildProcess::builder(command)
            .stderr(Stdio::null())
            .spawn()
            .map_err(|_| McpError::new("UPSTREAM", "无法启动本地服务"))?;

        let tools_dirty = Arc::new(AtomicBool::new(false));
        let client_config = ClientConfig::new(
            ClientCapabilities::default(),
            Implementation::new("kanshan-companion", env!("CARGO_PKG_VERSION")),
        )
        .with_protocol_version(ProtocolVersion::LATEST_WITH_INITIALIZE);
        let startup =
            tokio::time::timeout(self.call_timeout.max(STARTUP_TIMEOUT_FLOOR), async move {
                let client = HostClient {
                    config: client_config,
                    tools_dirty,
                }
                .serve(transport)
                .await
                .map_err(|_| "服务初始化失败")?;
                client
                    .peer()
                    .set_response_cache_config(ClientCacheConfig::disabled())
                    .await;
                let list = client
                    .peer()
                    .list_tools(None)
                    .await
                    .map_err(|_| "无法读取工具清单")?;
                let tools = list.tools.iter().map(tool_view).collect();
                let info = client.peer().peer_info();
                let server_name = info
                    .as_ref()
                    .and_then(|info| info.server_info.as_ref())
                    .map(|info| info.name.clone());
                let server_version = info
                    .as_ref()
                    .and_then(|info| info.server_info.as_ref())
                    .map(|info| info.version.clone());
                let protocol_version = info.as_ref().map(|info| info.protocol_version.to_string());
                Ok::<_, &'static str>((
                    client,
                    tools,
                    server_name,
                    server_version,
                    protocol_version,
                ))
            })
            .await;
        let (client, tools, server_name, server_version, protocol_version) = match startup {
            Ok(Ok(started)) => started,
            Ok(Err(message)) => return Err(McpError::new("UPSTREAM", message)),
            Err(_) => return Err(McpError::new("UPSTREAM", "服务启动超时")),
        };
        let dirty = client.service().tools_dirty.clone();
        let generation = self.next_generation.fetch_add(1, Ordering::Relaxed);
        self.running.lock().await.insert(
            server_id.to_string(),
            RunningServer {
                client,
                tools,
                server_name,
                server_version,
                protocol_version,
                tools_dirty: dirty,
                generation,
                lifecycle: gate.clone(),
            },
        );

        self.set_enabled(server_id, true)?;
        if let Err(error) = self.persist() {
            if let Some(mut server) = self.running.lock().await.remove(server_id) {
                let _ = server.client.close().await;
            }
            let _ = self.set_enabled(server_id, false);
            let _ = self.persist();
            return Err(error);
        }
        Ok(())
    }

    pub async fn disable(&self, server_id: &str) -> Result<(), McpError> {
        let gate = self.lifecycle_gate(server_id);
        let _start = gate.lock().await;
        self.server(server_id)?;
        let mut server = self.running.lock().await.remove(server_id);
        if !self.approvals.clear_server(server_id) {
            tracing::warn!(server_id, "MCP 旧授权清理失败");
        }
        self.set_enabled(server_id, false)?;
        let persistence = self.persist();
        if let Some(server) = server.as_mut() {
            match server
                .client
                .close_with_timeout(Duration::from_secs(3))
                .await
            {
                Ok(Some(_)) => {}
                Ok(None) => tracing::warn!(server_id, "MCP 服务清理超时"),
                Err(_) => return Err(McpError::new("UPSTREAM", "本地服务清理失败")),
            }
        }
        persistence
    }

    pub async fn prepare_write(
        &self,
        server_id: &str,
        tool: &str,
        args: serde_json::Map<String, serde_json::Value>,
        now_ms: u64,
    ) -> Result<ApprovalTicket, McpError> {
        self.require_enabled(server_id)?;
        let running = self.running.lock().await;
        let server = running
            .get(server_id)
            .ok_or_else(|| McpError::new("NOT_CONNECTED", "本地服务未连接"))?;
        if let Some(error) = server.stale_error() {
            return Err(error);
        }
        let view = self.allowed_tool(server, server_id, tool)?;
        validate_arguments(&view, &args)?;
        if view.safety != ToolSafety::Write {
            return Err(McpError::new("NOT_ALLOWED", "只读工具无需写授权"));
        }
        self.approvals.prepare_for_generation(
            server_id,
            tool,
            args,
            now_ms,
            server.generation,
            view.destructive_hint,
        )
    }

    pub async fn call_tool(
        &self,
        server_id: &str,
        tool: &str,
        args: serde_json::Map<String, serde_json::Value>,
        approval: Option<&ApprovalTicket>,
        now_ms: u64,
    ) -> Result<ToolCallOutput, McpError> {
        self.require_enabled(server_id)?;
        let target = {
            let running = self.running.lock().await;
            let server = running
                .get(server_id)
                .ok_or_else(|| McpError::new("NOT_CONNECTED", "本地服务未连接"))?;
            if let Some(error) = server.stale_error() {
                return Err(error);
            }
            let view = self.allowed_tool(server, server_id, tool)?;
            validate_arguments(&view, &args)?;
            (
                server.client.peer().clone(),
                server.tools_dirty.clone(),
                server.generation,
                view,
                server.lifecycle.clone(),
            )
        };
        let (peer, tools_dirty, generation, view, lifecycle) = target;
        let write = view.safety == ToolSafety::Write;
        if write {
            let ticket =
                approval.ok_or_else(|| McpError::new("APPROVAL_REQUIRED", "写操作需要逐次确认"))?;
            if ticket.server_id != server_id
                || ticket.tool != tool
                || ticket.generation != generation
            {
                return Err(McpError::new("ARGS_CHANGED", "授权目标已变化"));
            }
            if tools_dirty.load(Ordering::SeqCst) {
                let _ = self.retire_connection(server_id, generation).await;
                return Err(McpError::new(
                    "TOOLS_CHANGED",
                    "工具清单已变化，请重新启用并核对",
                ));
            }
            self.approvals.consume(ticket, args.clone(), now_ms)?;
        }
        if tools_dirty.load(Ordering::SeqCst) {
            let _ = self.retire_connection(server_id, generation).await;
            return Err(McpError::new(
                "TOOLS_CHANGED",
                "工具清单已变化，请重新启用并核对",
            ));
        }

        let params = CallToolRequestParams::new(tool.to_string()).with_arguments(args);
        let result = tokio::time::timeout(self.call_timeout, peer.call_tool(params)).await;
        match result {
            Ok(Ok(result)) => {
                let _commit = lifecycle.lock().await;
                let still_active = {
                    let running = self.running.lock().await;
                    running
                        .get(server_id)
                        .is_some_and(|server| server.generation == generation && server.is_active())
                        && !tools_dirty.load(Ordering::SeqCst)
                };
                if !still_active {
                    return Err(if write {
                        McpError::new("OUTCOME_UNKNOWN", "写操作已发出，结果未知，请勿自动重试")
                    } else {
                        McpError::new("NOT_CONNECTED", "本地服务未连接")
                    });
                }
                let is_error = result.is_error == Some(true);
                tracing::info!(server_id, tool, is_error, "MCP 工具调用完成");
                Ok(ToolCallOutput {
                    server_id: server_id.to_string(),
                    tool: tool.to_string(),
                    fetched_at_ms: unix_millis_now(),
                    content_text: result
                        .content
                        .iter()
                        .filter_map(|block| block.as_text())
                        .map(|text| text.text.as_str())
                        .collect::<Vec<_>>()
                        .join("\n"),
                    structured_content: result.structured_content,
                    is_error,
                })
            }
            Ok(Err(_)) => {
                let current = self.retire_connection(server_id, generation).await;
                let (code, message) = if write {
                    ("OUTCOME_UNKNOWN", "写操作已发出，结果未知，请勿自动重试")
                } else if current {
                    ("UPSTREAM", "本地服务调用失败")
                } else {
                    ("NOT_CONNECTED", "本地服务未连接")
                };
                tracing::warn!(server_id, tool, code, "MCP 工具调用失败");
                Err(McpError::new(code, message))
            }
            Err(_) => {
                let current = self.retire_connection(server_id, generation).await;
                let (code, message) = if write {
                    ("OUTCOME_UNKNOWN", "写操作已发出，结果未知，请勿自动重试")
                } else if current {
                    ("TIMEOUT", "本地服务调用超时")
                } else {
                    ("NOT_CONNECTED", "本地服务未连接")
                };
                tracing::warn!(server_id, tool, code, "MCP 工具调用失败");
                Err(McpError::new(code, message))
            }
        }
    }

    pub fn list_servers(&self) -> Vec<ServerStatus> {
        let running = self.running.try_lock().ok();
        self.config
            .lock()
            .map(|servers| {
                servers
                    .iter()
                    .map(|config| {
                        let connection = running
                            .as_ref()
                            .and_then(|all| all.get(&config.id))
                            .filter(|server| server.is_active());
                        ServerStatus {
                            id: config.id.clone(),
                            name: config.name.clone(),
                            server_name: connection.and_then(|server| server.server_name.clone()),
                            server_version: connection
                                .and_then(|server| server.server_version.clone()),
                            protocol_version: connection
                                .and_then(|server| server.protocol_version.clone()),
                            enabled: config.enabled && connection.is_some(),
                            tool_count: connection.map(|server| server.tools.len()).unwrap_or(0),
                        }
                    })
                    .collect()
            })
            .unwrap_or_default()
    }

    pub fn config_path(&self) -> Option<PathBuf> {
        self.config_path.clone()
    }

    pub fn server_configs(&self) -> Vec<McpServerConfig> {
        self.config
            .lock()
            .map(|servers| servers.clone())
            .unwrap_or_default()
    }

    pub async fn list_tools(&self, server_id: &str) -> Result<Vec<ToolView>, McpError> {
        self.require_enabled(server_id)?;
        let running = self.running.lock().await;
        let server = running
            .get(server_id)
            .ok_or_else(|| McpError::new("NOT_CONNECTED", "本地服务未连接"))?;
        if let Some(error) = server.stale_error() {
            return Err(error);
        }
        Ok(server.tools.clone())
    }

    pub async fn set_allowed_tools(
        &self,
        server_id: &str,
        tools: Vec<String>,
    ) -> Result<(), McpError> {
        self.require_enabled(server_id)?;
        let running = self.running.lock().await;
        let server = running
            .get(server_id)
            .ok_or_else(|| McpError::new("NOT_CONNECTED", "本地服务未连接"))?;
        if let Some(error) = server.stale_error() {
            return Err(error);
        }
        let known: HashSet<String> = server.tools.iter().map(|tool| tool.name.clone()).collect();
        if tools.iter().any(|tool| !known.contains(tool)) {
            return Err(McpError::new("UNKNOWN_TOOL", "工具未由服务声明"));
        }
        let mut tools = tools;
        tools.sort();
        tools.dedup();
        let previous = {
            let mut servers = self.lock_config()?;
            let server = servers
                .iter_mut()
                .find(|server| server.id == server_id)
                .ok_or_else(|| McpError::new("UNKNOWN_SERVER", "本地服务不存在"))?;
            let previous = server.allowed_tools.clone();
            server.allowed_tools = tools;
            previous
        };
        if let Err(error) = self.persist() {
            self.lock_config()?
                .iter_mut()
                .find(|server| server.id == server_id)
                .ok_or_else(|| McpError::new("UNKNOWN_SERVER", "本地服务不存在"))?
                .allowed_tools = previous;
            return Err(error);
        }
        Ok(())
    }

    fn allowed_tool(
        &self,
        running: &RunningServer,
        server_id: &str,
        tool: &str,
    ) -> Result<ToolView, McpError> {
        let view = running
            .tools
            .iter()
            .find(|candidate| candidate.name == tool)
            .cloned()
            .ok_or_else(|| McpError::new("UNKNOWN_TOOL", "工具未由服务声明"))?;
        let allowed = self
            .lock_config()?
            .iter()
            .find(|server| server.id == server_id)
            .ok_or_else(|| McpError::new("UNKNOWN_SERVER", "本地服务不存在"))?
            .allowed_tools
            .iter()
            .any(|allowed| allowed == tool);
        if !allowed {
            return Err(McpError::new("NOT_ALLOWED", "工具不在用户白名单中"));
        }
        Ok(view)
    }

    async fn retire_connection(&self, server_id: &str, generation: u64) -> bool {
        let gate = self.lifecycle_gate(server_id);
        let _start = gate.lock().await;
        let server = {
            let mut running = self.running.lock().await;
            if running.get(server_id).map(|server| server.generation) != Some(generation) {
                return false;
            }
            running.remove(server_id)
        };
        let Some(mut server) = server else {
            return false;
        };
        if !self.approvals.clear_server(server_id) {
            tracing::warn!(server_id, "MCP 旧授权清理失败");
        }
        if let Err(error) = self
            .set_enabled(server_id, false)
            .and_then(|_| self.persist())
        {
            tracing::warn!(server_id, code = error.code, "MCP 故障后配置清理失败");
        }
        match server
            .client
            .close_with_timeout(Duration::from_secs(3))
            .await
        {
            Ok(Some(_)) => {}
            Ok(None) => tracing::warn!(server_id, "MCP 故障后进程清理超时"),
            Err(_) => tracing::warn!(server_id, "MCP 故障后进程清理失败"),
        }
        true
    }

    fn lifecycle_gate(&self, server_id: &str) -> Arc<tokio::sync::Mutex<()>> {
        let Ok(mut gates) = self.lifecycle.lock() else {
            return Arc::new(tokio::sync::Mutex::new(()));
        };
        gates
            .entry(server_id.to_string())
            .or_insert_with(|| Arc::new(tokio::sync::Mutex::new(())))
            .clone()
    }

    fn server(&self, server_id: &str) -> Result<McpServerConfig, McpError> {
        self.lock_config()?
            .iter()
            .find(|server| server.id == server_id)
            .cloned()
            .ok_or_else(|| McpError::new("UNKNOWN_SERVER", "本地服务不存在"))
    }

    fn require_enabled(&self, server_id: &str) -> Result<(), McpError> {
        if self.server(server_id)?.enabled {
            Ok(())
        } else {
            Err(McpError::new("NOT_CONNECTED", "本地服务未连接"))
        }
    }

    fn set_enabled(&self, server_id: &str, enabled: bool) -> Result<(), McpError> {
        self.lock_config()?
            .iter_mut()
            .find(|server| server.id == server_id)
            .ok_or_else(|| McpError::new("UNKNOWN_SERVER", "本地服务不存在"))?
            .enabled = enabled;
        Ok(())
    }

    fn lock_config(&self) -> Result<std::sync::MutexGuard<'_, Vec<McpServerConfig>>, McpError> {
        self.config
            .lock()
            .map_err(|_| McpError::new("INTERNAL", "服务配置状态不可用"))
    }

    fn persist(&self) -> Result<(), McpError> {
        let Some(path) = self.config_path.as_deref() else {
            return Ok(());
        };
        save_config(
            path,
            &McpConfig {
                servers: self.lock_config()?.clone(),
            },
        )
    }
}
