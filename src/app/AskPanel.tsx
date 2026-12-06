import { useRef, type KeyboardEvent } from "react";

import { errorText } from "../chat/errors";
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
  liveError
}: AskPanelProps) {
  const composing = useRef(false);
  const configured = chat.model?.configured === true;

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
        placeholder="说说你卡在哪，或直接搜经验"
        aria-label="提问或搜索经验"
        rows={3}
      />
      <div className="tool-ask-bar">
        <span className="tool-ask-hint">
          {configured
            ? contextLabel
              ? `依据：${contextLabel}`
              : canProcess
                ? "回车处理 · Shift+回车换行"
                : "没有匹配的经验"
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
      {chat.messages.length > 0 ? (
        <div className="tool-thread" aria-live="polite">
          <p className="tool-thread-meta">共 {chat.messages.length} 条对话</p>
          {chat.messages.map((message) => (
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
