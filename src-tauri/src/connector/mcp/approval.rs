use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde_json::{Map, Value};
use sha2::{Digest, Sha256};

use super::contract::McpError;

const APPROVAL_TTL_MS: u64 = 60_000;

#[derive(Debug, Clone, serde::Serialize, PartialEq, Eq)]
pub struct ApprovalArgument {
    pub name: String,
    pub value_type: String,
}

#[derive(Debug, Clone, serde::Serialize, PartialEq, Eq)]
pub struct ApprovalTicket {
    pub operation_id: String,
    pub server_id: String,
    pub tool: String,
    pub args_digest: String,
    pub generation: u64,
    pub expires_at_ms: u64,
    pub summary: String,
    pub arguments: Vec<ApprovalArgument>,
    pub impact: String,
}

struct StoredApproval {
    server_id: String,
    tool: String,
    args_digest: String,
    generation: u64,
    expires_at_ms: u64,
}

pub struct ApprovalStore {
    approvals: Mutex<HashMap<String, StoredApproval>>,
    next_operation_id: AtomicU64,
    ttl_ms: u64,
}

impl ApprovalStore {
    pub fn new() -> Self {
        Self::with_ttl(Duration::from_millis(APPROVAL_TTL_MS))
    }

    pub fn with_ttl(ttl: Duration) -> Self {
        Self {
            approvals: Mutex::new(HashMap::new()),
            next_operation_id: AtomicU64::new(1),
            ttl_ms: u64::try_from(ttl.as_millis()).unwrap_or(u64::MAX),
        }
    }

    pub fn prepare(
        &self,
        server_id: &str,
        tool: &str,
        args: Map<String, Value>,
        now_ms: u64,
    ) -> Result<ApprovalTicket, McpError> {
        self.prepare_with_impact(server_id, tool, args, now_ms, true)
    }

    pub fn prepare_with_impact(
        &self,
        server_id: &str,
        tool: &str,
        args: Map<String, Value>,
        now_ms: u64,
        destructive: bool,
    ) -> Result<ApprovalTicket, McpError> {
        self.prepare_for_generation(server_id, tool, args, now_ms, 0, destructive)
    }

    pub fn prepare_for_generation(
        &self,
        server_id: &str,
        tool: &str,
        args: Map<String, Value>,
        now_ms: u64,
        generation: u64,
        destructive: bool,
    ) -> Result<ApprovalTicket, McpError> {
        let args_digest = digest_args(&args)?;
        let arguments = preview_arguments(&args);
        let impact = if destructive {
            "可能破坏现有内容"
        } else {
            "仅新增或修改目标内容"
        };
        let expires_at_ms = now_ms
            .checked_add(self.ttl_ms)
            .ok_or_else(|| McpError::new("APPROVAL_EXPIRED", "授权有效期无效"))?;
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|value| value.as_millis())
            .unwrap_or(0);
        let sequence = self.next_operation_id.fetch_add(1, Ordering::Relaxed);
        let operation_id = format!("mcp-op-{stamp}-{sequence}");
        let approval = StoredApproval {
            server_id: server_id.to_string(),
            tool: tool.to_string(),
            args_digest: args_digest.clone(),
            generation,
            expires_at_ms,
        };
        self.approvals
            .lock()
            .map_err(|_| McpError::new("INTERNAL", "授权状态不可用"))?
            .insert(operation_id.clone(), approval);

        Ok(ApprovalTicket {
            operation_id,
            server_id: server_id.to_string(),
            tool: tool.to_string(),
            args_digest,
            generation,
            expires_at_ms,
            summary: format!(
                "{tool} · {} 个参数 · {} · {impact}",
                arguments.len(),
                arguments
                    .iter()
                    .map(|argument| format!("{}:{}", argument.name, argument.value_type))
                    .collect::<Vec<_>>()
                    .join(",")
            ),
            arguments,
            impact: impact.to_string(),
        })
    }

    pub fn consume(
        &self,
        ticket: &ApprovalTicket,
        args: Map<String, Value>,
        now_ms: u64,
    ) -> Result<(), McpError> {
        let args_digest = digest_args(&args)?;
        let mut approvals = self
            .approvals
            .lock()
            .map_err(|_| McpError::new("INTERNAL", "授权状态不可用"))?;
        let Some(stored) = approvals.get(&ticket.operation_id) else {
            return Err(McpError::new("OPERATION_REPLAYED", "授权不存在或已使用"));
        };
        if now_ms >= stored.expires_at_ms {
            approvals.remove(&ticket.operation_id);
            return Err(McpError::new("APPROVAL_EXPIRED", "写操作授权已过期"));
        }
        if stored.server_id != ticket.server_id
            || stored.tool != ticket.tool
            || stored.generation != ticket.generation
            || stored.args_digest != args_digest
            || ticket.args_digest != args_digest
        {
            return Err(McpError::new("ARGS_CHANGED", "授权后参数已变化"));
        }
        approvals.remove(&ticket.operation_id);
        Ok(())
    }

    pub fn clear_server(&self, server_id: &str) -> bool {
        let Ok(mut approvals) = self.approvals.lock() else {
            return false;
        };
        approvals.retain(|_, approval| approval.server_id != server_id);
        true
    }
}

fn preview_arguments(args: &Map<String, Value>) -> Vec<ApprovalArgument> {
    let mut arguments: Vec<ApprovalArgument> = args
        .iter()
        .map(|(name, value)| ApprovalArgument {
            name: name.clone(),
            value_type: value_type(value).to_string(),
        })
        .collect();
    arguments.sort_by(|left, right| left.name.cmp(&right.name));
    arguments
}

fn value_type(value: &Value) -> &'static str {
    match value {
        Value::Null => "null",
        Value::Bool(_) => "boolean",
        Value::Number(_) => "number",
        Value::String(_) => "string",
        Value::Array(_) => "array",
        Value::Object(_) => "object",
    }
}

fn digest_args(args: &Map<String, Value>) -> Result<String, McpError> {
    let bytes = serde_json::to_vec(args)
        .map_err(|_| McpError::new("INVALID_ARGS", "工具参数无法序列化"))?;
    let digest = Sha256::digest(bytes);
    Ok(digest.iter().map(|byte| format!("{byte:02x}")).collect())
}
