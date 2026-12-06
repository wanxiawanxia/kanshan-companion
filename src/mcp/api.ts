import { invoke } from "@tauri-apps/api/core";

import {
  parseMcpServerStatus,
  parseMcpToolView,
  parseMcpWriteOutcome,
  parseMcpWritePreview,
  type McpServerStatus,
  type McpToolView,
  type McpWriteOutcome,
  type McpWritePreview
} from "./protocol";

export class McpApiError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "McpApiError";
    this.code = code;
  }
}

export interface McpServerConfigInfo {
  readonly id: string;
  readonly name: string;
  readonly enabled: boolean;
  readonly allowedTools: readonly string[];
}

export interface McpConfigInfo {
  readonly path: string | null;
  readonly servers: readonly McpServerConfigInfo[];
}

function parseMcpConfigInfo(value: unknown): McpConfigInfo | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  if (!Array.isArray(record.servers)) return null;
  const servers: McpServerConfigInfo[] = [];
  for (const item of record.servers) {
    if (typeof item !== "object" || item === null) return null;
    const server = item as Record<string, unknown>;
    if (
      typeof server.id !== "string" ||
      typeof server.name !== "string" ||
      typeof server.enabled !== "boolean" ||
      !Array.isArray(server.allowedTools) ||
      server.allowedTools.some((tool) => typeof tool !== "string")
    ) {
      return null;
    }
    servers.push({
      id: server.id,
      name: server.name,
      enabled: server.enabled,
      allowedTools: server.allowedTools as string[]
    });
  }
  return {
    path: typeof record.path === "string" ? record.path : null,
    servers
  };
}

export async function getMcpConfigInfo(): Promise<McpConfigInfo> {
  const value = await invoke<unknown>("mcp_config_info");
  const parsed = parseMcpConfigInfo(value);
  if (!parsed) throw new McpApiError("INVALID_CONFIG", "MCP 配置格式无效");
  return parsed;
}

export async function setMcpAllowedTools(
  serverId: string,
  tools: readonly string[]
): Promise<void> {
  await invoke("mcp_set_allowed_tools", { serverId, tools });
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

export async function prepareMcpWrite(
  taskId: string,
  attemptId: string,
  serverId: string,
  tool: string,
  args: Record<string, unknown>
): Promise<McpWritePreview> {
  const value = await invoke<unknown>("mcp_prepare_write", {
    taskId,
    attemptId,
    serverId,
    tool,
    arguments: args
  });
  const parsed = parseMcpWritePreview(value);
  if (!parsed) throw new McpApiError("INVALID_PREVIEW", "写入预览格式无效");
  return parsed;
}

export async function confirmMcpWrite(
  operationId: string,
  args: Record<string, unknown>
): Promise<McpWriteOutcome> {
  const value = await invoke<unknown>("mcp_confirm_write", { operationId, arguments: args });
  const parsed = parseMcpWriteOutcome(value);
  if (!parsed) throw new McpApiError("INVALID_OUTPUT", "写入结果格式无效");
  return parsed;
}

export async function cancelMcpWrite(operationId: string): Promise<void> {
  await invoke("mcp_cancel_write", { operationId });
}

export async function prepareMcpRestore(operationId: string): Promise<McpWritePreview> {
  const value = await invoke<unknown>("mcp_prepare_restore", { operationId });
  const parsed = parseMcpWritePreview(value);
  if (!parsed) throw new McpApiError("INVALID_PREVIEW", "恢复预览格式无效");
  return parsed;
}

export async function confirmMcpRestore(operationId: string): Promise<McpWriteOutcome> {
  const value = await invoke<unknown>("mcp_confirm_restore", { operationId });
  const parsed = parseMcpWriteOutcome(value);
  if (!parsed) throw new McpApiError("INVALID_OUTPUT", "恢复结果格式无效");
  return parsed;
}

export async function cancelMcpRestore(operationId: string): Promise<void> {
  await invoke("mcp_cancel_restore", { operationId });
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
