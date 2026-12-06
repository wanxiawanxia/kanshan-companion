import { useEffect, useState } from "react";

import {
  disableMcpServer,
  enableMcpServer,
  listMcpServers,
  listMcpTools
} from "../mcp/api";
import type { McpServerStatus, McpToolView } from "../mcp/protocol";

export function McpSection() {
  const [servers, setServers] = useState<readonly McpServerStatus[]>([]);
  const [tools, setTools] = useState<Readonly<Record<string, readonly McpToolView[]>>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    listMcpServers()
      .then((next) => {
        if (active) setServers(next);
      })
      .catch((caught) => {
        if (active) setError(caught instanceof Error ? caught.message : "MCP 暂不可用");
      });
    return () => {
      active = false;
    };
  }, []);

  const refresh = async () => {
    const next = await listMcpServers();
    setServers(next);
  };

  const toggle = async (server: McpServerStatus) => {
    setBusy(server.id);
    setError(null);
    try {
      if (server.enabled) {
        await disableMcpServer(server.id);
        setTools((current) => ({ ...current, [server.id]: [] }));
      } else {
        await enableMcpServer(server.id);
      }
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "MCP 操作失败");
    } finally {
      setBusy(null);
    }
  };

  const loadTools = async (server: McpServerStatus) => {
    setBusy(server.id);
    setError(null);
    try {
      const next = await listMcpTools(server.id);
      setTools((current) => ({ ...current, [server.id]: next }));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "工具列表读取失败");
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="tool-drawer-section mcp-section" aria-label="MCP 工具">
      <h3>MCP 只读工具</h3>
      <p className="tool-note">
        服务来源为固定本机配置，界面不接收启动命令；写工具需后续审批阶段。
      </p>
      {error ? (
        <p className="tool-error" role="alert">
          {error}
        </p>
      ) : null}
      {servers.length === 0 && !error ? (
        <p className="tool-note">还没有启用的 MCP 服务。</p>
      ) : null}
      <ul className="mcp-list">
        {servers.map((server) => (
          <li key={server.id} className="mcp-item">
            <div className="mcp-item-head">
              <strong>{server.name}</strong>
              <span>{server.enabled ? `已连接 · ${server.tool_count} 个工具` : "未启用"}</span>
            </div>
            <div className="mcp-item-actions">
              <button
                type="button"
                className="tool-btn"
                disabled={busy === server.id}
                onClick={() => void toggle(server)}
              >
                {server.enabled ? "停用" : "启用"}
              </button>
              {server.enabled ? (
                <button
                  type="button"
                  className="tool-btn"
                  disabled={busy === server.id}
                  onClick={() => void loadTools(server)}
                >
                  查看工具
                </button>
              ) : null}
            </div>
            {(tools[server.id] ?? []).length > 0 ? (
              <ul className="mcp-tools">
                {(tools[server.id] ?? []).map((tool) => (
                  <li key={tool.name}>
                    <span>{tool.name}</span>
                    <span className={tool.safety === "ReadOnly" ? "mcp-safe" : "mcp-write"}>
                      {tool.safety === "ReadOnly" ? "只读" : "写 · 后续审批"}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
