use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use super::{
    default_config_path, load_config, McpConfig, McpError, McpHost, ServerStatus, ToolCallOutput,
    ToolSafety, ToolView,
};

pub struct McpRuntime {
    host: Arc<McpHost>,
}

impl McpRuntime {
    pub fn new(host: McpHost) -> Self {
        Self {
            host: Arc::new(host),
        }
    }

    pub fn load_default() -> Result<Self, McpError> {
        let config_path = default_config_path();
        let config = match config_path.as_deref() {
            Some(path) => load_config(path)?,
            None => McpConfig::default(),
        };
        Ok(Self::new(McpHost::new(
            config,
            config_path,
            Duration::from_secs(10),
            Duration::from_secs(60),
        )))
    }

    pub fn list_servers(&self) -> Vec<ServerStatus> {
        self.host.list_servers()
    }

    pub async fn enable(&self, server_id: &str) -> Result<(), McpError> {
        self.host.enable(server_id).await
    }

    pub async fn disable(&self, server_id: &str) -> Result<(), McpError> {
        self.host.disable(server_id).await
    }

    pub async fn list_tools(&self, server_id: &str) -> Result<Vec<ToolView>, McpError> {
        self.host.list_tools(server_id).await
    }

    pub async fn call_read_only(
        &self,
        server_id: &str,
        tool: &str,
        arguments: serde_json::Map<String, serde_json::Value>,
    ) -> Result<ToolCallOutput, McpError> {
        let tools = self.host.list_tools(server_id).await?;
        read_only_tool(&tools, tool)?;
        self.host
            .call_tool(server_id, tool, arguments, None, now_ms())
            .await
    }
}

pub fn read_only_tool<'a>(tools: &'a [ToolView], tool: &str) -> Result<&'a ToolView, McpError> {
    let view = tools
        .iter()
        .find(|view| view.name == tool)
        .ok_or_else(|| McpError::new("UNKNOWN_TOOL", "工具未由服务声明"))?;
    if view.safety != ToolSafety::ReadOnly {
        return Err(McpError::new(
            "MCP_WRITE_NOT_AVAILABLE",
            "当前只开放只读工具，写操作需要后续审批阶段",
        ));
    }
    Ok(view)
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::read_only_tool;
    use crate::connector::mcp::{ToolSafety, ToolView};

    fn tool(name: &str, safety: ToolSafety) -> ToolView {
        ToolView {
            name: name.into(),
            title: None,
            description: None,
            input_schema: serde_json::json!({"type": "object"}),
            output_schema: None,
            destructive_hint: false,
            safety,
        }
    }

    #[test]
    fn allows_read_only_and_rejects_write_and_unknown_tools() {
        let tools = vec![
            tool("read_scene", ToolSafety::ReadOnly),
            tool("write_scene", ToolSafety::Write),
        ];
        assert_eq!(
            read_only_tool(&tools, "read_scene").unwrap().name,
            "read_scene"
        );
        assert_eq!(
            read_only_tool(&tools, "write_scene").unwrap_err().code,
            "MCP_WRITE_NOT_AVAILABLE"
        );
        assert_eq!(
            read_only_tool(&tools, "missing").unwrap_err().code,
            "UNKNOWN_TOOL"
        );
    }
}
