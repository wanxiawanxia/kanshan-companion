import { useState } from "react";

import helloUrl from "../shell/assets/kanshan/static/hello.png";
import { createAnswerDraft, toMarkdown } from "../experience/draft";
import type { PracticeFeedback } from "../experience/feedback";
import { openExternal } from "../shell/shellApi";
import { buildFeedbackText } from "./feedbackText";
import {
  authorName,
  itemTitle,
  modeLabel,
  timeLabel,
  type ToolItem
} from "./toolState";

interface ReturnPageProps {
  readonly item: ToolItem | null;
  readonly practiceRecords: readonly PracticeFeedback[];
  readonly draft: string | null;
  readonly onDraftChange: (value: string) => void;
  readonly onGoPractice: () => void;
}

type ReturnTab = "feedback" | "draft";

export function ReturnPage({
  item,
  practiceRecords,
  draft,
  onDraftChange,
  onGoPractice
}: ReturnPageProps) {
  const [tab, setTab] = useState<ReturnTab>("feedback");
  const [feedbackText, setFeedbackText] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (!item) {
    return (
      <main className="stage-empty">
        <p>先从经验页选一条经验，再整理回流内容。</p>
        <button type="button" className="tool-btn primary" onClick={onGoPractice}>
          去实践页
        </button>
      </main>
    );
  }

  const latest = practiceRecords[0];
  const generateFeedback = () => {
    if (!latest) {
      setNotice("先记录一次实践");
      return;
    }
    const text = buildFeedbackText(latest, item);
    if (!text) {
      setNotice("缺少原文链接，无法生成反馈文本");
      return;
    }
    setFeedbackText(text);
    setNotice("反馈文本已生成，可修改后复制");
  };

  const generateDraft = () => {
    if (!latest) {
      setNotice("先记录一次实践");
      return;
    }
    if (!item.view.canonicalUrl) {
      setNotice("缺少原文链接");
      return;
    }
    try {
      const resultLabels: Record<string, string> = {
        useful: "有用",
        partial: "部分有效",
        not_useful: "没解决"
      };
      const answer = createAnswerDraft({
        question: `「${itemTitle(item)}」这条经验怎么用？`,
        background: `来源：${authorName(item.view)} · ${modeLabel(item.view)}`,
        attempted: "按经验卡步骤实际尝试。",
        approach: item.card.claim,
        result: `${resultLabels[latest.result] ?? latest.result}${
          latest.environment ? `；环境：${latest.environment}` : ""
        }${latest.cost ? `；成本：${latest.cost}` : ""}`,
        citations: [
          {
            authorDisplay: authorName(item.view),
            url: item.view.canonicalUrl,
            usedIn: ["result"]
          }
        ]
      });
      onDraftChange(toMarkdown(answer));
      setTab("draft");
      setNotice("回答草稿已生成，请核对后发布");
    } catch {
      setNotice("草稿生成失败");
    }
  };

  const copy = () => {
    const text = tab === "feedback" ? feedbackText : draft;
    if (!text) {
      setNotice("还没有可复制的内容");
      return;
    }
    const clipboard = navigator.clipboard;
    if (!clipboard) {
      setNotice("当前环境不支持复制");
      return;
    }
    void clipboard.writeText(text).then(
      () => setNotice("已复制"),
      () => setNotice("复制失败")
    );
  };

  const open = async () => {
    if (!item.view.canonicalUrl) {
      setNotice("原文链接不可用");
      return;
    }
    const ok = await openExternal(item.view.canonicalUrl);
    setNotice(ok ? null : "没能打开原文");
  };

  return (
    <main className="return-page">
      <div className="stage-hero">
        <div>
          <div className="ask-kicker">看山 · 回流</div>
          <h1>把结果带回去</h1>
          <p className="ask-lede">整理成可发布的反馈或回答草稿。看山不会自动发布。</p>
        </div>
        <div className="stage-companion" aria-hidden="true">
          <span className="ask-bubble">发布前，再核对一遍。</span>
          <img src={helloUrl} alt="" />
        </div>
      </div>

      <div className="return-layout">
        <section className="return-card">
          <div className="return-tabs" role="tablist" aria-label="回流内容">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "feedback"}
              className={tab === "feedback" ? "on" : undefined}
              onClick={() => setTab("feedback")}
            >
              反馈文本
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "draft"}
              className={tab === "draft" ? "on" : undefined}
              onClick={() => setTab("draft")}
            >
              回答草稿
            </button>
          </div>

          {tab === "feedback" ? (
            <>
              {feedbackText !== null ? (
                <textarea
                  className="return-text"
                  value={feedbackText}
                  aria-label="反馈文本"
                  onChange={(event) => setFeedbackText(event.target.value)}
                />
              ) : (
                <div className="return-empty">
                  <p>还没有反馈文本。</p>
                  <button type="button" className="tool-btn" onClick={generateFeedback}>
                    生成反馈文本
                  </button>
                </div>
              )}
            </>
          ) : (
            <>
              {draft ? (
                <textarea
                  className="return-text"
                  value={draft}
                  aria-label="回答草稿"
                  onChange={(event) => onDraftChange(event.target.value)}
                />
              ) : (
                <div className="return-empty">
                  <p>还没有回答草稿。</p>
                  <button type="button" className="tool-btn" onClick={generateDraft}>
                    生成回答草稿
                  </button>
                </div>
              )}
            </>
          )}

          <div className="return-actions">
            <span className="return-hint">发布前请再核对版本和原文链接</span>
            <button type="button" className="tool-btn" onClick={copy}>
              复制文本
            </button>
            <button type="button" className="tool-btn" onClick={() => void open()}>
              打开原文
            </button>
          </div>
          {notice ? <p className="tool-note">{notice}</p> : null}
        </section>

        <aside className="return-side">
          <div className="return-source">
            <span className="context-kicker">来源经验</span>
            <h2>{itemTitle(item)}</h2>
            <p>
              {authorName(item.view)} · {modeLabel(item.view)} · {timeLabel(item.view)}
            </p>
            {latest ? (
              <span className="tool-tag ok">
                实践：
                {latest.result === "useful"
                  ? "有用"
                  : latest.result === "partial"
                    ? "部分有效"
                    : "没解决"}
              </span>
            ) : null}
          </div>
          <div className="return-note">
            系统不自动评论、不自动私信、不自动发布。反馈文本不长期保存，关闭后需重新生成。
          </div>
        </aside>
      </div>

      <button type="button" className="tool-link" onClick={onGoPractice}>
        回到实践
      </button>
    </main>
  );
}
