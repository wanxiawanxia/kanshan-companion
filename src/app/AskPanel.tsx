import { useRef, useState, type KeyboardEvent } from "react";

import { errorText } from "../chat/errors";
import { clearChatHistory } from "../chat/modelApi";
import type { LiveChatView } from "../chat/useLiveChat";
import type { MemoryRecallHit } from "../memory";
import { scopeLabel } from "./memoryRecall";

interface AskPanelProps {
  readonly chat: LiveChatView;
  readonly contextLabel: string | null;
  readonly canProcess: boolean;
  readonly memoryHits: readonly MemoryRecallHit[];
  readonly onIgnoreMemory: (memoryId: string) => void;
  readonly onProcess: () => void;
  readonly onQueryChange: (value: string) => void;
  readonly onOpenSettings: () => void;
  readonly onLiveSearch: () => void;
  readonly liveLoading: boolean;
  readonly liveError: string | null;
  readonly liveNotice: string | null;
}

export function AskPanel({
  chat,
  contextLabel,
  canProcess,
  memoryHits,
  onIgnoreMemory,
  onProcess,
  onQueryChange,
  onOpenSettings,
  onLiveSearch,
  liveLoading,
  liveError,
  liveNotice
}: AskPanelProps) {
  const composing = useRef(false);
  const configured = chat.model?.configured === true;
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [historyNotice, setHistoryNotice] = useState<string | null>(null);
  const [historyQuery, setHistoryQuery] = useState("");
  const normalizedQuery = historyQuery.trim().toLowerCase();
  const historyMessages = normalizedQuery
    ? chat.messages.filter((message) => message.text.toLowerCase().includes(normalizedQuery))
    : chat.messages;

  const exportHistory = () => {
    const stamp = new Date().toISOString().slice(0, 10);
    const text = chat.messages
      .map(
        (message) =>
          `[${message.createdAt}] ${message.role === "user" ? "你" : "看山"}\n${message.text}`
      )
      .join("\n\n");
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `看山-聊天记录-${stamp}.txt`;
    anchor.click();
    URL.revokeObjectURL(url);
    setHistoryNotice("聊天记录已导出");
  };

  const clearHistory = async () => {
    setClearing(true);
    setHistoryNotice(null);
    try {
      await clearChatHistory("main");
      await chat.refresh();
      setConfirmClear(false);
      setHistoryNotice("聊天历史已清空，任务记录不受影响");
    } catch (caught) {
      setHistoryNotice(caught instanceof Error ? caught.message : "清空聊天历史失败");
    } finally {
      setClearing(false);
    }
  };

  const submit = () => {
    if (composing.current) return;
    onProcess();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing &&
      !composing.current
    ) {
      event.preventDefault();
      submit();
    }
  };

  return (
    <section className="tool-ask" aria-label="提问">
      <textarea
        className="tool-ask-input"
        value={chat.draft}
        onChange={(event) => onQueryChange(event.target.value)}
        onKeyDown={onKeyDown}
        onCompositionStart={() => {
          composing.current = true;
        }}
        onCompositionEnd={() => {
          composing.current = false;
        }}
        placeholder="说说你卡在哪，例如：Blender 渲染噪点怎么调？"
        aria-label="提问内容"
        rows={3}
      />
      <div className="tool-ask-bar">
        <span className="tool-ask-hint">
          {configured
            ? contextLabel
              ? `依据：${contextLabel}`
              : canProcess
                ? "回车处理 · Shift+回车换行"
                : "先选一条经验，或点下方「最近经验」"
            : "未配置模型"}
        </span>
        {!configured ? (
          <button type="button" className="tool-link" onClick={onOpenSettings}>
            打开设置
          </button>
        ) : null}
        <button
          type="button"
          className="tool-btn"
          onClick={onLiveSearch}
          disabled={liveLoading || chat.draft.trim().length === 0}
        >
          {liveLoading ? "检索中…" : "知乎实时"}
        </button>
        {chat.busy ? (
          <button
            type="button"
            className="tool-btn"
            onClick={() => void chat.cancel()}
          >
            停止
          </button>
        ) : (
          <button
            type="button"
            className="tool-btn primary"
            onClick={submit}
            disabled={
              !chat.canSend || !canProcess || chat.draft.trim().length === 0
            }
          >
            让看山处理
          </button>
        )}
      </div>
      {liveNotice ? (
        <p className="tool-note" role="status">
          {liveNotice}
        </p>
      ) : null}
      {configured && memoryHits.length > 0 ? (
        <div className="tool-memory-basis" aria-label="本次回答依据">
          <p className="tool-memory-meta">本次依据 {memoryHits.length} 条已确认记忆</p>
          <ul className="tool-memory-list">
            {memoryHits.map((hit) => (
              <li key={hit.memoryId} className="tool-memory-item">
                <p className="tool-memory-text">{hit.text}</p>
                <p className="tool-memory-meta">
                  {scopeLabel(hit.scope)} · 来源会话 {hit.sourceSessionId} · 确认于{" "}
                  {hit.confirmedAt.slice(0, 10)}
                </p>
                <button
                  type="button"
                  className="tool-link"
                  onClick={() => onIgnoreMemory(hit.memoryId)}
                >
                  仅本次忽略
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="tool-session-bar">
        <select
          value={chat.sessionId}
          aria-label="切换会话"
          onChange={(event) => {
            const next = event.target.value;
            if (next !== chat.sessionId) void chat.switchSession(next);
          }}
        >
          {chat.sessions.length === 0 ? (
            <option value="main">主会话</option>
          ) : null}
          {chat.sessions.map((session) => (
            <option key={session.sessionId} value={session.sessionId}>
              {session.sessionId === "main"
                ? `主会话 · ${session.messageCount} 条`
                : `会话 ${session.sessionId.slice(-6)} · ${session.messageCount} 条`}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="tool-btn"
          onClick={() => void chat.createSession()}
        >
          新会话
        </button>
        {chat.sessionId !== "main" ? (
          <button
            type="button"
            className="tool-link"
            onClick={() => {
              if (window.confirm("删除当前会话？此操作无法恢复。")) {
                void chat.deleteSession(chat.sessionId);
              }
            }}
          >
            删除会话
          </button>
        ) : null}
      </div>

      {chat.messages.length > 0 ? (
        <section className="tool-history" aria-label="聊天历史">
          <div className="tool-history-head">
            <strong>历史记录</strong>
            <span>
              {normalizedQuery
                ? `${historyMessages.length}/${chat.messages.length} 条`
                : `${chat.messages.length} 条`}
            </span>
            <div className="tool-history-tools">
              <input
                type="search"
                value={historyQuery}
                placeholder="搜索对话"
                aria-label="搜索聊天历史"
                onChange={(event) => setHistoryQuery(event.target.value)}
              />
              <button type="button" className="tool-link" onClick={exportHistory}>
                导出
              </button>
              {confirmClear ? null : (
                <button
                  type="button"
                  className="tool-link"
                  onClick={() => setConfirmClear(true)}
                >
                  清空
                </button>
              )}
            </div>
          </div>
          {confirmClear ? (
            <div className="tool-history-confirm" role="alertdialog" aria-label="确认清空聊天历史">
              <span>清空后无法恢复，任务记录不会删除。</span>
              <button
                type="button"
                className="tool-btn danger"
                disabled={clearing}
                onClick={() => void clearHistory()}
              >
                确认清空
              </button>
              <button
                type="button"
                className="tool-btn"
                onClick={() => setConfirmClear(false)}
              >
                取消
              </button>
            </div>
          ) : null}
          {historyNotice ? (
            <p className="tool-note" role="status">
              {historyNotice}
            </p>
          ) : null}
          <div className="tool-thread" aria-live="polite">
            {historyMessages.length === 0 ? (
              <p className="tool-note">没有匹配的对话</p>
            ) : null}
            {historyMessages.map((message) => (
              <article key={message.messageId} className={`tool-msg ${message.role}`}>
                <span className="tool-msg-role">
                  {message.role === "user" ? "你" : "看山 · 模型处理"}
                </span>
                <p>
                  {message.text || (message.status === "streaming" ? "…" : "")}
                </p>
                {message.status === "error" ? (
                  <span className="tool-msg-error">
                    {errorText(message.errorCode)}
                  </span>
                ) : null}
              </article>
            ))}
          </div>
        </section>
      ) : null}
      {liveError ? (
        <p className="tool-error" role="alert">
          {liveError}
        </p>
      ) : null}
      {chat.errorCode ? (
        <p className="tool-error" role="alert">
          {errorText(chat.errorCode)}
        </p>
      ) : null}
    </section>
  );
}
