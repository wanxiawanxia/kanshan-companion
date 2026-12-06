import { useEffect, useRef, type KeyboardEvent } from "react";

import { errorText } from "../chat/errors";
import type { ChatMessage } from "../chat/protocol";
import { useLiveChat } from "../chat/useLiveChat";
import { resolveCompanionAsset } from "./character";
import { hideBubble, openWorkbench } from "./shellApi";
import "./bubble.css";

function BubbleMessage({
  message,
  petSource
}: {
  readonly message: ChatMessage;
  readonly petSource: string;
}) {
  const isUser = message.role === "user";
  return (
    <article className={`bubble-msg ${isUser ? "user" : "assistant"}`}>
      {isUser ? (
        <span className="bubble-avatar user" aria-hidden="true">你</span>
      ) : (
        <img className="bubble-avatar" src={petSource} alt="" />
      )}
      <div className="bubble-msg-body">
        <span className="bubble-msg-author">
          {isUser ? "你" : "看山 · 模型回答 · 非社区来源"}
        </span>
        <p>
          {message.text ||
            (message.status === "streaming" ? "…" : "")}
        </p>
        {message.status === "error" ? (
          <span className="bubble-msg-error">{errorText(message.errorCode)}</span>
        ) : null}
        {message.status === "cancelled" ? (
          <span className="bubble-msg-meta">已停止，保留已说部分。</span>
        ) : null}
      </div>
    </article>
  );
}

export function BubbleWindow() {
  const chat = useLiveChat();
  const composing = useRef(false);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const pet = resolveCompanionAsset(
    chat.presentation.asset,
    chat.reducedMotion
  );
  const unconfigured = chat.model !== null && !chat.model.configured;
  const recent = chat.messages.slice(-2);
  const showTyping =
    chat.busy &&
    !recent.some(
      (message) => message.role === "assistant" && message.status === "streaming"
    );

  useEffect(() => {
    document.documentElement.dataset.view = "bubble";
    return () => {
      delete document.documentElement.dataset.view;
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        void hideBubble();
      }
    };
    const onFocus = () => {
      inputRef.current?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("focus", onFocus);
    inputRef.current?.focus();
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  const send = () => {
    if (composing.current) return;
    void chat.send();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing &&
      !composing.current
    ) {
      event.preventDefault();
      send();
    }
  };

  return (
    <div className="bubble-stage">
      <section className="bubble-card" aria-label="看山轻聊">
        <header className="bubble-head">
          <img
            className={`bubble-pet${chat.presentation.desaturated ? " desaturated" : ""}`}
            src={pet.source}
            alt=""
          />
          <div className="bubble-drag" data-tauri-drag-region>
            <strong>看山</strong>
            <span role="status" aria-live="polite">
              {chat.presentation.label}
            </span>
          </div>
          <button
            type="button"
            className="bubble-close"
            onClick={() => void hideBubble()}
            aria-label="收起轻聊"
          >
            ×
          </button>
        </header>

        <div className="bubble-thread" aria-live="polite">
          {!chat.connected ? (
            <p className="bubble-note">桌面壳未连接</p>
          ) : null}
          {chat.connected && chat.model === null ? (
            <div className="bubble-note">正在读取模型配置…</div>
          ) : null}
          {unconfigured ? (
            <div className="bubble-note">
              <strong>未配置模型</strong>
              <button
                type="button"
                className="bubble-link"
                onClick={() => void openWorkbench("settings")}
              >
                去设置 →
              </button>
            </div>
          ) : null}
          {recent.map((message) => (
            <BubbleMessage
              key={message.messageId}
              message={message}
              petSource={pet.source}
            />
          ))}
          {showTyping ? (
            <div className="bubble-typing" aria-hidden="true">
              <span />
              <span />
              <span />
            </div>
          ) : null}
          {chat.messages.length > 2 ? (
            <button
              type="button"
              className="bubble-more"
              onClick={() => void openWorkbench()}
            >
              查看全部 {chat.messages.length} 条 →
            </button>
          ) : null}
        </div>

        <div className="bubble-footer">
          {chat.errorCode ? (
            <div className="bubble-error" role="alert">
              {errorText(chat.errorCode)}
              <button type="button" className="bubble-link" onClick={chat.retry}>
                放回输入框
              </button>
            </div>
          ) : null}
          <form
            className="bubble-composer"
            onSubmit={(event) => {
              event.preventDefault();
              send();
            }}
          >
            <label htmlFor="bubble-input">问看山</label>
            <textarea
              id="bubble-input"
              ref={inputRef}
              value={chat.draft}
              onChange={(event) => chat.setDraft(event.target.value)}
              onKeyDown={onKeyDown}
              onCompositionStart={() => {
                composing.current = true;
              }}
              onCompositionEnd={() => {
                composing.current = false;
              }}
              placeholder={
                unconfigured
                  ? "先在设置里配置模型"
                  : "问一句，或说说你现在在做什么…"
              }
              disabled={!chat.connected || !chat.model?.configured}
              rows={2}
            />
            <div className="bubble-actions">
              <span className="bubble-hint">
                {chat.model?.configured ? "模型回答 · 非社区来源" : "未配置模型"}
              </span>
              <button
                type="button"
                className="bubble-secondary"
                onClick={() => void openWorkbench()}
              >
                到工作台继续
              </button>
              {chat.busy ? (
                <button
                  type="button"
                  className="bubble-primary"
                  onClick={() => void chat.cancel()}
                >
                  停止
                </button>
              ) : (
                <button
                  type="submit"
                  className="bubble-primary"
                  disabled={!chat.canSend || chat.draft.trim().length === 0}
                >
                  发送
                </button>
              )}
            </div>
          </form>
        </div>
      </section>
    </div>
  );
}
