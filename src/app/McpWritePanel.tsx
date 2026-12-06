import { useEffect, useState } from "react";

import {
  cancelMcpRestore,
  cancelMcpWrite,
  confirmMcpRestore,
  confirmMcpWrite,
  listMcpServers,
  listMcpTools,
  prepareMcpRestore,
  prepareMcpWrite
} from "../mcp/api";
import type {
  McpServerStatus,
  McpToolView,
  McpWriteOutcome,
  McpWritePreview
} from "../mcp/protocol";
import type { TaskPlan, TaskView } from "../taskCore/protocol";

interface McpWritePanelProps {
  readonly task: TaskView;
  readonly plan: TaskPlan | null;
  readonly onConfirmed: () => Promise<void>;
}

function parseArgs(text: string): Record<string, unknown> | null {
  try {
    const value = JSON.parse(text) as unknown;
    if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
    return value as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function McpWritePanel({ task, plan, onConfirmed }: McpWritePanelProps) {
  const [servers, setServers] = useState<readonly McpServerStatus[]>([]);
  const [serverId, setServerId] = useState<string>("");
  const [tools, setTools] = useState<readonly McpToolView[]>([]);
  const [toolName, setToolName] = useState<string>("");
  const [argsText, setArgsText] = useState("{}");
  const [preview, setPreview] = useState<McpWritePreview | null>(null);
  const [restorePreview, setRestorePreview] = useState<McpWritePreview | null>(null);
  const [outcome, setOutcome] = useState<McpWriteOutcome | null>(null);
  const [lastOperationId, setLastOperationId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    listMcpServers()
      .then((items) => {
        if (active) setServers(items.filter((item) => item.enabled));
      })
      .catch(() => {
        if (active) setServers([]);
      });
    return () => {
      active = false;
    };
  }, []);

  const chooseServer = async (id: string) => {
    setServerId(id);
    setToolName("");
    setTools([]);
    setPreview(null);
    setRestorePreview(null);
    setOutcome(null);
    setError(null);
    try {
      const items = await listMcpTools(id);
      setTools(items.filter((item) => item.safety === "Write"));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "工具列表读取失败");
    }
  };

  const prepare = async () => {
    const args = parseArgs(argsText);
    if (!args) {
      setError("参数必须是 JSON 对象");
      return;
    }
    setBusy(true);
    setError(null);
    setOutcome(null);
    setRestorePreview(null);
    try {
      setPreview(await prepareMcpWrite(task.taskId, task.attemptId, selectedServerId, selectedTool, args));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "准备写入失败");
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (!preview) return;
    const args = parseArgs(argsText);
    if (!args) {
      setError("参数必须是 JSON 对象");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      setOutcome(await confirmMcpWrite(preview.operationId, args));
      setLastOperationId(preview.operationId);
      setPreview(null);
      await onConfirmed();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "写入失败");
      setPreview(null);
      await onConfirmed();
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    if (!preview) return;
    setBusy(true);
    try {
      await cancelMcpWrite(preview.operationId);
      setPreview(null);
      setOutcome(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "取消失败");
    } finally {
      setBusy(false);
    }
  };

  const prepareRestore = async () => {
    if (!lastOperationId) return;
    setBusy(true);
    setError(null);
    try {
      setRestorePreview(await prepareMcpRestore(lastOperationId));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "无法准备恢复");
    } finally {
      setBusy(false);
    }
  };

  const confirmRestore = async () => {
    if (!restorePreview) return;
    setBusy(true);
    setError(null);
    try {
      setOutcome(await confirmMcpRestore(restorePreview.operationId));
      setRestorePreview(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "恢复失败");
      setRestorePreview(null);
    } finally {
      setBusy(false);
    }
  };

  const cancelRestore = async () => {
    if (!restorePreview) return;
    setBusy(true);
    try {
      await cancelMcpRestore(restorePreview.operationId);
      setRestorePreview(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "取消恢复失败");
    } finally {
      setBusy(false);
    }
  };

  const planStep = plan?.steps.find((item) => item.safety === "write");
  const selectedServerId = serverId || planStep?.serverId || "";
  const selectedTool = toolName || planStep?.tool || "";
  const writeTools = tools;
  return (
    <div className="mcp-write" aria-label="MCP 写操作">
      <p className="tool-note">
        写操作绑定当前任务计划；参数由你填写，不从模型计划读取。未确认不会执行，结果未知不会自动重试。
      </p>
      <div className="mcp-write-controls">
        <select
          aria-label="写入服务"
          value={selectedServerId}
          disabled={busy}
          onChange={(event) => void chooseServer(event.target.value)}
        >
          <option value="">选择已启用服务</option>
          {servers.map((server) => (
            <option key={server.id} value={server.id}>
              {server.name}
            </option>
          ))}
        </select>
        <select
          aria-label="写入工具"
          value={selectedTool}
          disabled={busy || !selectedServerId}
          onChange={(event) => {
            setToolName(event.target.value);
            setPreview(null);
          }}
        >
          <option value="">选择写工具</option>
          {writeTools.map((tool) => (
            <option key={tool.name} value={tool.name}>
              {tool.name}
            </option>
          ))}
        </select>
      </div>
      <label className="mcp-write-args">
        参数（JSON 对象）
        <textarea
          value={argsText}
          disabled={busy}
          onChange={(event) => {
            setArgsText(event.target.value);
            setPreview(null);
          }}
        />
      </label>
      {preview ? (
        <div className="mcp-write-preview" role="status">
          <strong>{preview.summary}</strong>
          <span>{preview.impact}</span>
          <span>操作 {preview.operationId}，确认后只执行一次。</span>
          <div className="mcp-write-actions">
            <button type="button" className="tool-btn primary" disabled={busy} onClick={() => void confirm()}>
              确认执行
            </button>
            <button type="button" className="tool-btn" disabled={busy} onClick={() => void cancel()}>
              取消
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="tool-btn"
          disabled={busy || !selectedServerId || !selectedTool}
          onClick={() => void prepare()}
        >
          准备写入
        </button>
      )}
      {outcome ? (
        <div className="mcp-write-preview" role="status">
          <strong>{outcome.output.is_error ? "工具报告失败" : "工具返回结果"}</strong>
          <pre className="mcp-write-result">{outcome.output.content_text}</pre>
          <span>执行前：{JSON.stringify(outcome.before)}</span>
          <span>执行后：{JSON.stringify(outcome.after)}</span>
          {outcome.restore_available && lastOperationId ? (
            <button type="button" className="tool-btn" disabled={busy} onClick={() => void prepareRestore()}>
              准备恢复
            </button>
          ) : null}
        </div>
      ) : null}
      {restorePreview ? (
        <div className="mcp-write-preview" role="status">
          <strong>{restorePreview.summary}</strong>
          <span>{restorePreview.impact}</span>
          <div className="mcp-write-actions">
            <button type="button" className="tool-btn primary" disabled={busy} onClick={() => void confirmRestore()}>
              确认恢复
            </button>
            <button type="button" className="tool-btn" disabled={busy} onClick={() => void cancelRestore()}>
              取消恢复
            </button>
          </div>
        </div>
      ) : null}
      {error ? (
        <p className="tool-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
