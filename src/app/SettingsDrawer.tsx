import { useEffect, useRef, useState } from "react";

import { errorText } from "../chat/errors";
import {
  ChatApiError,
  clearChatHistory,
  clearModelApiKey,
  saveModelConfig,
  testModelConnection
} from "../chat/modelApi";
import type { ModelConfigView } from "../chat/protocol";
import { McpSection } from "./McpSection";
import { MemorySection } from "./MemorySection";
import { ZhihuSection } from "./ZhihuSection";
import type { MemoryView } from "./useMemory";

interface SettingsDrawerProps {
  readonly open: boolean;
  readonly model: ModelConfigView | null;
  readonly version: string;
  readonly memory: MemoryView;
  readonly legacyDraft: string | null;
  readonly onDiscardLegacyDraft: () => void;
  readonly onClose: () => void;
  readonly onModelChange: (config: ModelConfigView) => void;
  readonly onClearData: () => void;
  readonly onChatHistoryCleared: () => void;
}

function codeOf(error: unknown): string {
  return error instanceof ChatApiError ? error.code : "UNKNOWN";
}

const SETTINGS_TABS = [
  { id: "model", label: "模型" },
  { id: "zhihu", label: "知乎" },
  { id: "mcp", label: "MCP" },
  { id: "memory", label: "记忆" },
  { id: "data", label: "数据" },
  { id: "about", label: "关于" }
] as const;

type SettingsTab = (typeof SETTINGS_TABS)[number]["id"];

export function SettingsDrawer({
  open,
  model,
  version,
  memory,
  legacyDraft,
  onDiscardLegacyDraft,
  onClose,
  onModelChange,
  onClearData,
  onChatHistoryCleared
}: SettingsDrawerProps) {
  const [baseUrl, setBaseUrl] = useState(model?.baseUrl ?? "");
  const [modelName, setModelName] = useState(model?.model ?? "");
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [tested, setTested] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [legacyNotice, setLegacyNotice] = useState<string | null>(null);
  const [confirmLegacyDelete, setConfirmLegacyDelete] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmChatClear, setConfirmChatClear] = useState(false);
  const [chatNotice, setChatNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<SettingsTab>("model");
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    returnFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    return () => {
      returnFocusRef.current?.focus();
    };
  }, [open]);

  useEffect(() => {
    if (confirmClear) cancelRef.current?.focus();
  }, [confirmClear]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const save = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const config = await saveModelConfig({
        baseUrl: baseUrl.trim(),
        model: modelName.trim(),
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {})
      });
      onModelChange(config);
      setBaseUrl(config.baseUrl);
      setModelName(config.model);
      setApiKey("");
      setTested(false);
      setNotice("已保存");
    } catch (caught) {
      setError(errorText(codeOf(caught)));
    } finally {
      setBusy(false);
    }
  };

  const clearHistory = async () => {
    setBusy(true);
    setChatNotice(null);
    try {
      await clearChatHistory("main");
      setConfirmChatClear(false);
      setChatNotice("聊天记录已清空，任务记录不受影响");
      onChatHistoryCleared();
    } catch (caught) {
      setChatNotice(caught instanceof Error ? caught.message : "清空聊天记录失败");
    } finally {
      setBusy(false);
    }
  };

  const clearKey = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const config = await clearModelApiKey();
      onModelChange(config);
      setTested(false);
      setNotice("密钥已清除");
    } catch (caught) {
      setError(errorText(codeOf(caught)));
    } finally {
      setBusy(false);
    }
  };

  const copyLegacyDraft = async () => {
    if (legacyDraft === null || !navigator.clipboard) {
      setLegacyNotice("当前环境不支持复制");
      return;
    }
    try {
      await navigator.clipboard.writeText(legacyDraft);
      setLegacyNotice("旧草稿已复制");
    } catch {
      setLegacyNotice("复制失败，可手动选择文本复制");
    }
  };

  const test = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await testModelConnection();
      setTested(true);
      setNotice("鉴权连通");
    } catch (caught) {
      setTested(false);
      setError(errorText(codeOf(caught)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="tool-drawer-backdrop" onClick={onClose}>
      <aside
        className="tool-drawer"
        role="dialog"
        aria-label="设置"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="tool-drawer-head">
          <h2>设置</h2>
          <button
            type="button"
            className="tool-icon-btn"
            ref={closeRef}
            onClick={onClose}
            aria-label="关闭设置"
          >
            ×
          </button>
        </header>

        <nav className="tool-drawer-nav" role="tablist" aria-label="设置分类">
          {SETTINGS_TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              className={tab === item.id ? "on" : undefined}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>

        {tab === "model" ? (
        <section className="tool-drawer-section">
          <h3>模型</h3>
          <div className="tool-actions" aria-label="模型预设">
            <button
              type="button"
              className="tool-btn"
              onClick={() => {
                setBaseUrl("https://api.deepseek.com/v1");
                setModelName("deepseek-chat");
              }}
            >
              DeepSeek Chat
            </button>
            <button
              type="button"
              className="tool-btn"
              onClick={() => {
                setBaseUrl("https://api.deepseek.com/v1");
                setModelName("deepseek-reasoner");
              }}
            >
              DeepSeek Reasoner
            </button>
          </div>
          <label className="tool-field">
            <span>服务地址</span>
            <input
              type="url"
              value={baseUrl}
              onChange={(event) => setBaseUrl(event.target.value)}
              placeholder="https://api.openai.com/v1"
              autoComplete="url"
            />
          </label>
          <label className="tool-field">
            <span>模型名</span>
            <input
              type="text"
              value={modelName}
              onChange={(event) => setModelName(event.target.value)}
              placeholder="gpt-4o-mini"
              autoComplete="off"
            />
          </label>
          <label className="tool-field">
            <span>API Key</span>
            <input
              type="password"
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              placeholder={model?.hasApiKey ? "已保存，留空不改" : "本地服务可留空"}
              autoComplete="new-password"
            />
          </label>
          <div className="tool-drawer-actions">
            <button
              type="button"
              className="tool-btn primary"
              onClick={() => void save()}
              disabled={busy || !baseUrl.trim() || !modelName.trim()}
            >
              保存
            </button>
            <button
              type="button"
              className="tool-btn"
              onClick={() => void clearKey()}
              disabled={busy || !model?.hasApiKey}
            >
              清除 Key
            </button>
            <button
              type="button"
              className="tool-btn"
              onClick={() => void test()}
              disabled={busy || !model?.configured}
            >
              测试
            </button>
          </div>
          <div className="tool-status">
            <span className={`tool-chip ${tested ? "ok" : model?.configured ? "warn" : ""}`}>
              {tested ? "鉴权连通" : model?.configured ? "已保存，未验证" : "未配置"}
            </span>
            {model?.keyringAvailable === false ? (
              <span className="tool-chip warn">凭据存储不可用</span>
            ) : null}
          </div>
          {error ? (
            <p className="tool-error" role="alert">
              {error}
            </p>
          ) : null}
          {notice ? (
            <p className="tool-note" role="status">
              {notice}
            </p>
          ) : null}
        </section>
        ) : null}

        {tab === "memory" ? <MemorySection memory={memory} /> : null}
        {tab === "mcp" ? <McpSection /> : null}
        {tab === "zhihu" ? <ZhihuSection /> : null}

        {tab === "data" ? (
        <section className="tool-drawer-section">
          <h3>数据</h3>
          {confirmChatClear ? (
            <div className="tool-confirm" role="alertdialog" aria-label="确认清空聊天记录">
              <p>将清除当前 main 会话的聊天消息和最终回答，无法恢复；任务记录不会删除。</p>
              <div className="tool-drawer-actions">
                <button
                  type="button"
                  className="tool-btn danger"
                  disabled={busy}
                  onClick={() => void clearHistory()}
                >
                  确认清空聊天
                </button>
                <button
                  type="button"
                  className="tool-btn"
                  onClick={() => setConfirmChatClear(false)}
                >
                  取消
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              className="tool-btn"
              disabled={busy}
              onClick={() => setConfirmChatClear(true)}
            >
              清空聊天记录
            </button>
          )}
          {chatNotice ? (
            <p className="tool-note" role="status">
              {chatNotice}
            </p>
          ) : null}
          {confirmClear ? (
            <div
              className="tool-confirm"
              role="alertdialog"
              aria-label="确认清空本机状态"
            >
              <p>将清除本机的采纳、实践、草稿、记忆与首启记录，无法恢复。</p>
              <div className="tool-drawer-actions">
                <button
                  type="button"
                  className="tool-btn danger"
                  onClick={onClearData}
                >
                  确认清空
                </button>
                <button
                  type="button"
                  className="tool-btn"
                  ref={cancelRef}
                  onClick={() => setConfirmClear(false)}
                >
                  取消
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              className="tool-btn"
              onClick={() => setConfirmClear(true)}
            >
              清空本机状态
            </button>
          )}

          {legacyDraft !== null ? (
            <div className="tool-feedback tool-legacy-draft">
              <div className="tool-draft-head">
                <strong>未关联经验的旧草稿</strong>
              </div>
              <p className="tool-note">
                旧版没有记录这份草稿属于哪条经验，因此未自动绑定。你可以查看或复制后自行归档。
              </p>
              <textarea
                value={legacyDraft}
                readOnly
                aria-label="未关联经验的旧草稿"
              />
              <div className="tool-drawer-actions">
                <button
                  type="button"
                  className="tool-btn"
                  onClick={() => void copyLegacyDraft()}
                >
                  复制旧草稿
                </button>
                <button
                  type="button"
                  className="tool-btn"
                  onClick={() => setConfirmLegacyDelete(true)}
                >
                  删除旧草稿
                </button>
              </div>
              {confirmLegacyDelete ? (
                <div className="tool-confirm" role="alertdialog" aria-label="确认删除旧草稿">
                  <p>删除后无法恢复。建议先复制留存。</p>
                  <div className="tool-drawer-actions">
                    <button
                      type="button"
                      className="tool-btn danger"
                      onClick={() => {
                        onDiscardLegacyDraft();
                        setConfirmLegacyDelete(false);
                        setLegacyNotice("旧草稿已删除");
                      }}
                    >
                      确认删除
                    </button>
                    <button
                      type="button"
                      className="tool-btn"
                      onClick={() => setConfirmLegacyDelete(false)}
                    >
                      取消
                    </button>
                  </div>
                </div>
              ) : null}
              {legacyNotice ? (
                <p className="tool-note" role="status">
                  {legacyNotice}
                </p>
              ) : null}
            </div>
          ) : null}
        </section>
        ) : null}

        {tab === "about" ? (
          <section className="tool-drawer-section">
            <h3>关于</h3>
            <p className="tool-note">{version}</p>
            <p className="tool-note">看山·共进 · Windows 桌面数字伙伴</p>
          </section>
        ) : null}
      </aside>
    </div>
  );
}
