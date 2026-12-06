use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use super::contract::McpError;

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, PartialEq, Eq)]
pub struct McpServerConfig {
    pub id: String,
    pub name: String,
    pub command: String,
    pub args: Vec<String>,
    pub env: BTreeMap<String, String>,
    pub enabled: bool,
    pub allowed_tools: Vec<String>,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, Default, PartialEq, Eq)]
pub struct McpConfig {
    pub servers: Vec<McpServerConfig>,
}

pub fn default_config_path() -> Option<PathBuf> {
    std::env::var_os("APPDATA").map(|appdata| {
        PathBuf::from(appdata)
            .join("KanshanCompanion")
            .join("mcp-servers.json")
    })
}

fn invalid(message: &str) -> McpError {
    McpError::new("INVALID_CONFIG", message)
}

fn validate(config: &McpConfig) -> Result<(), McpError> {
    let mut ids = std::collections::HashSet::new();
    for (index, server) in config.servers.iter().enumerate() {
        let path = format!("servers[{index}]");
        let valid_id = !server.id.is_empty()
            && server.id.chars().all(|ch| {
                ch.is_ascii_lowercase() || ch.is_ascii_digit() || ch == '-'
            });
        if !valid_id {
            return Err(invalid(&format!("{path}.id")));
        }
        if !ids.insert(server.id.clone()) {
            return Err(invalid(&format!("{path}.id")));
        }
        if server.name.trim().is_empty() || server.command.trim().is_empty() {
            return Err(invalid(&format!("{path}.name")));
        }
        let mut tools = std::collections::HashSet::new();
        for (tool_index, tool) in server.allowed_tools.iter().enumerate() {
            if tool.trim().is_empty() || !tools.insert(tool.clone()) {
                return Err(invalid(&format!("{path}.allowed_tools[{tool_index}]")));
            }
        }
    }
    Ok(())
}

pub fn load_config(path: &Path) -> Result<McpConfig, McpError> {
    if !path.exists() {
        return Ok(McpConfig::default());
    }
    let text = std::fs::read_to_string(path).map_err(|_| invalid("无法读取服务配置"))?;
    let text = text.strip_prefix('\u{feff}').unwrap_or(&text);
    let config: McpConfig =
        serde_json::from_str(text).map_err(|_| invalid("服务配置格式无效"))?;
    validate(&config)?;
    Ok(config)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn loads_config_with_utf8_bom() {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|value| value.as_nanos())
            .unwrap_or(0);
        let path = std::env::temp_dir().join(format!("kanshan-mcp-bom-{stamp}.json"));
        let body = r#"{"servers":[{"id":"demo","name":"Demo","command":"node","args":[],"env":{},"enabled":false,"allowed_tools":[]}]}"#;
        std::fs::write(&path, format!("\u{feff}{body}")).unwrap();
        let config = load_config(&path).unwrap();
        assert_eq!(config.servers.len(), 1);
        std::fs::remove_file(path).unwrap();
    }
}

pub fn save_config(path: &Path, config: &McpConfig) -> Result<(), McpError> {
    validate(config)?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|_| invalid("无法创建服务配置目录"))?;
    }
    let text = serde_json::to_string_pretty(config).map_err(|_| invalid("服务配置序列化失败"))?;
    std::fs::write(path, text).map_err(|_| invalid("无法保存服务配置"))
}
