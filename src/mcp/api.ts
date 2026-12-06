import { invoke } from "@tauri-apps/api/core";

import {
  parseMcpServerStatus,
  parseMcpToolView,
  type McpServerStatus,
  type McpToolView
} from "./protocol";

export class McpApiError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "McpApiError";
    this.code = code;
  }
}

export async function listMcpServers(): Promise<readonly McpServerStatus[]> {
  try {
    const value = await invoke<unknown>("mcp_list_servers");
    if (!Array.isArray(value)) throw new McpApiError("INVALID_STATUS", "服务列表格式无效");
    return value.map((item) => {
      const parsed = parseMcpServerStatus(item);
      if (!parsed) throw new McpApiError("INVALID_STATUS", "服务列表格式无效");
      return parsed;
    });
  } catch (error) {
    if (error instanceof McpApiError) throw error;
    throw new McpApiError("MCP_UNAVAILABLE", "MCP 暂不可用");
  }
}

export async function enableMcpServer(serverId: string): Promise<void> {
  await invoke("mcp_enable", { serverId });
}

export async function disableMcpServer(serverId: string): Promise<void> {
  await invoke("mcp_disable", { serverId });
}

export async function listMcpTools(serverId: string): Promise<readonly McpToolView[]> {
  const value = await invoke<unknown>("mcp_list_tools", { serverId });
  if (!Array.isArray(value)) throw new McpApiError("INVALID_TOOLS", "工具列表格式无效");
  return value.map((item) => {
    const parsed = parseMcpToolView(item);
    if (!parsed) throw new McpApiError("INVALID_TOOLS", "工具列表格式无效");
    return parsed;
  });
}
