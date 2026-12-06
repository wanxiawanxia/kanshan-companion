import { useEffect, useRef, useState } from "react";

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
import { filterFeedbackRecords, type SavedFeedbackRecord } from "./workspaceStorage";

interface ReturnPageProps {
  readonly item: ToolItem | null;
  readonly practiceRecords: readonly PracticeFeedback[];
  readonly draft: string | null;
  readonly feedbacks: readonly SavedFeedbackRecord[];
  readonly onDraftChange: (value: string) => void;
  readonly onClearDraft: () => void;
  readonly onSaveFeedback: (input: {
    readonly id: string;
    readonly cardId: string;
    readonly cardTitle: string;
    readonly text: string;
  }) => SavedFeedbackRecord;
  readonly onDeleteFeedback: (id: string) => void;
  readonly onGoPractice: () => void;
}

type ReturnTab = "feedback" | "draft";

function clockLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "时间未知";
  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  });
}

export function ReturnPage({
  item,
  practiceRecords,
  draft,
  feedbacks,
  onDraftChange,
  onClearDraft,
  onSaveFeedback,
  onDeleteFeedback,
  onGoPractice
}: ReturnPageProps) {
  const [tab, setTab] = useState<ReturnTab>("feedback");
  const [editing, setEditing] = useState<{
    readonly itemId: string;
    readonly id: string;
    readonly text: string;
  } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [confirmDraftClear, setConfirmDraftClear] = useState(false);
  const saveTimer = useRef<number | null>(null);

  const itemId = item?.id ?? null;
  const latestRecord =
    itemId === null
      ? null
      : [...feedbacks]
          .filter((entry) => entry.cardId === itemId)
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0] ??
        null;
  // 当前编辑内容优先；没有编辑时回显该经验最近一次自动保存的反馈文本。
  const activeFeedback =
    editing !== null && editing.itemId === itemId
      ? editing
      : latestRecord !== null && itemId !== null
        ? { itemId, id: latestRecord.id, text: latestRecord.text }
        : null;
  const feedbackText = activeFeedback?.text ?? null;
  const currentFeedbackId = activeFeedback?.id ?? null;

  useEffect(() => {
    return () => {
      if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
    };
  }, []);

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
  const cardFeedbacks = feedbacks
    .filter((record) => record.cardId === item.id)
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  const visibleFeedbacks = filterFeedbackRecords(cardFeedbacks, query);
  const currentRecord =
    feedbacks.find((record) => record.id === currentFeedbackId) ?? null;
  const draftMatches =
    draft !== null && draft.length > 0
      ? query.trim().length === 0 ||
        draft.toLowerCase().includes(query.trim().toLowerCase())
      : false;
  const recordCount = cardFeedbacks.length + (draft ? 1 : 0);

  const persistFeedback = (text: string, id: string) => {
    return onSaveFeedback({
      id,
      cardId: item.id,
      cardTitle: itemTitle(item),
      text
    });
  };

  const scheduleSave = (text: string) => {
    const id = currentFeedbackId ?? `${item.id}:draft`;
    if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      persistFeedback(text, id);
    }, 400);
  };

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
    const id = `${item.id}:${latest.feedbackId}`;
    setEditing({ itemId: item.id, id, text });
    persistFeedback(text, id);
    setNotice("反馈文本已生成并自动保存到本机，可修改后复制");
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
      setNotice("回答草稿已生成并自动保存到本机，请核对后发布");
    } catch {
      setNotice("草稿生成失败");
    }
  };

  const loadFeedback = (record: SavedFeedbackRecord) => {
    setEditing({ itemId: item.id, id: record.id, text: record.text });
    setTab("feedback");
    setNotice("已载入历史反馈文本，可继续修改");
  };

  const deleteFeedbackRecord = (record: SavedFeedbackRecord) => {
    onDeleteFeedback(record.id);
    if (currentFeedbackId === record.id) {
      setEditing(null);
    }
    setNotice("反馈文本记录已删除");
  };

  const deleteDraft = () => {
    onClearDraft();
    setConfirmDraftClear(false);
    setNotice("回答草稿已删除");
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
                  onChange={(event) => {
                    setEditing({
                      itemId: item.id,
                      id: currentFeedbackId ?? `${item.id}:draft`,
                      text: event.target.value
                    });
                    scheduleSave(event.target.value);
                  }}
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
            <span className="return-hint">
              {tab === "feedback"
                ? currentRecord
                  ? `已自动保存到本机 · ${clockLabel(currentRecord.updatedAt)}`
                  : "反馈文本会自动保存在本机"
                : draft
                  ? "已自动保存到本机"
                  : "草稿输入后自动保存"}
            </span>
            {tab === "draft" && draft ? (
              confirmDraftClear ? (
                <>
                  <button type="button" className="tool-btn danger" onClick={deleteDraft}>
                    确认删除草稿
                  </button>
                  <button
                    type="button"
                    className="tool-btn"
                    onClick={() => setConfirmDraftClear(false)}
                  >
                    取消
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="tool-btn"
                  onClick={() => setConfirmDraftClear(true)}
                >
                  删除草稿
                </button>
              )
            ) : null}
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

          <div className="return-records">
            <div className="return-records-head">
              <span className="context-kicker">回流记录</span>
              <span className="tool-chip">{recordCount} 条</span>
            </div>
            <input
              className="return-records-search"
              type="search"
              value={query}
              aria-label="搜索回流记录"
              placeholder="搜索记录内容"
              onChange={(event) => setQuery(event.target.value)}
            />
            <ul className="return-records-list">
              {draftMatches ? (
                <li>
                  <button
                    type="button"
                    className="return-record-main"
                    onClick={() => setTab("draft")}
                  >
                    <strong>回答草稿</strong>
                    <span>{draft?.slice(0, 50)}</span>
                  </button>
                  <button
                    type="button"
                    className="tool-btn link"
                    onClick={() => setConfirmDraftClear(true)}
                  >
                    删除
                  </button>
                </li>
              ) : null}
              {visibleFeedbacks.map((record) => (
                <li key={record.id}>
                  <button
                    type="button"
                    className="return-record-main"
                    onClick={() => loadFeedback(record)}
                  >
                    <strong>反馈文本 · {clockLabel(record.updatedAt)}</strong>
                    <span>{record.text.slice(0, 50)}</span>
                  </button>
                  <button
                    type="button"
                    className="tool-btn link"
                    onClick={() => deleteFeedbackRecord(record)}
                  >
                    删除
                  </button>
                </li>
              ))}
            </ul>
            {recordCount === 0 || (visibleFeedbacks.length === 0 && !draftMatches) ? (
              <p className="tool-note">没有匹配的记录</p>
            ) : null}
          </div>

          <div className="return-note">
            反馈文本与回答草稿自动保存在本机，可查询和删除；系统不自动评论、不自动私信、不自动发布。
          </div>
        </aside>
      </div>

      <button type="button" className="tool-link" onClick={onGoPractice}>
        回到实践
      </button>
    </main>
  );
}
