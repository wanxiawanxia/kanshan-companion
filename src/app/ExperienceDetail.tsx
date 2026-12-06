import { useState } from "react";

import type { Roundtable } from "../data/schema";
import { createAnswerDraft, toMarkdown } from "../experience/draft";
import type { PracticeFeedback, PracticeResult } from "../experience/feedback";
import { openExternal } from "../shell/shellApi";
import { Avatar } from "./common";
import { buildFeedbackText } from "./feedbackText";
import {
  authorName,
  conditionsLabel,
  itemTitle,
  modeLabel,
  stalenessLabel,
  timeLabel,
  type ToolItem
} from "./toolState";

const RESULT_LABELS: Record<PracticeResult, string> = {
  useful: "有用",
  partial: "部分有效",
  not_useful: "没解决"
};

interface ExperienceDetailProps {
  readonly item: ToolItem | null;
  readonly table: Roundtable | null;
  readonly adopted: boolean;
  readonly practiced: boolean;
  readonly tableConfirmed: boolean;
  readonly tableFavorite: boolean;
  readonly practiceRecords: readonly PracticeFeedback[];
  readonly draft: string | null;
  readonly onToggleAdopt: () => void;
  readonly onConfirmTable: () => boolean;
  readonly onToggleFavorite: () => boolean;
  readonly onSubmitPractice: (input: {
    readonly result: PracticeResult;
    readonly environment: string | null;
    readonly cost: string | null;
    readonly attested: boolean;
  }) => boolean;
  readonly onDraftChange: (value: string) => void;
}

export function ExperienceDetail({
  item,
  table,
  adopted,
  practiced,
  tableConfirmed,
  tableFavorite,
  practiceRecords,
  draft,
  onToggleAdopt,
  onConfirmTable,
  onToggleFavorite,
  onSubmitPractice,
  onDraftChange
}: ExperienceDetailProps) {
  const [practiceOpen, setPracticeOpen] = useState(false);
  const [result, setResult] = useState<PracticeResult>("useful");
  const [environment, setEnvironment] = useState("");
  const [cost, setCost] = useState("");
  const [attested, setAttested] = useState(false);
  const [feedbackText, setFeedbackText] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (!item) {
    return (
      <section className="tool-detail" aria-label="经验详情">
        <p className="tool-empty">选择一条经验</p>
      </section>
    );
  }

  const { view, seat, card } = item;
  const latest = practiceRecords[0];

  const submitPractice = () => {
    if (!attested) {
      setNotice("先确认你已实际试过");
      return;
    }
    const ok = onSubmitPractice({
      result,
      environment: environment.trim() || null,
      cost: cost.trim() || null,
      attested: true
    });
    setNotice(ok ? "实践记录已保存" : "未通过实践校验");
    if (ok) {
      setPracticeOpen(false);
      setAttested(false);
    }
  };

  const open = async () => {
    if (!view.canonicalUrl) {
      setNotice("原文链接不可用");
      return;
    }
    const ok = await openExternal(view.canonicalUrl);
    setNotice(ok ? null : `没能打开原文，可手动复制：${view.canonicalUrl}`);
  };

  const write = () => {
    if (!latest) {
      setNotice("先记录一次实践");
      return;
    }
    if (!view.canonicalUrl) {
      setNotice("缺少原文链接");
      return;
    }
    try {
      const answer = createAnswerDraft({
        question: `「${itemTitle(item)}」这条经验怎么用？`,
        background: `来源：${authorName(view)} · ${modeLabel(view)}`,
        attempted: "按经验卡步骤实际尝试。",
        approach: card.claim,
        result: `${RESULT_LABELS[latest.result]}${
          latest.environment ? `；环境：${latest.environment}` : ""
        }${latest.cost ? `；成本：${latest.cost}` : ""}`,
        citations: [
          {
            authorDisplay: authorName(view),
            url: view.canonicalUrl,
            usedIn: ["result"]
          }
        ]
      });
      onDraftChange(toMarkdown(answer));
      setNotice("草稿已保存");
    } catch {
      setNotice("来源缺少可核验信息");
    }
  };

  const copy = () => {
    if (!draft) return;
    const clipboard = navigator.clipboard;
    if (!clipboard) {
      setNotice("当前环境不支持复制");
      return;
    }
    void clipboard.writeText(draft).then(
      () => setNotice("已复制"),
      () => setNotice("复制失败")
    );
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
    setFeedbackText(text);
    setNotice("反馈文本已生成，可修改后复制");
  };

  const copyFeedback = () => {
    if (!feedbackText) return;
    const clipboard = navigator.clipboard;
    if (!clipboard) {
      setNotice("当前环境不支持复制");
      return;
    }
    void clipboard.writeText(feedbackText).then(
      () => setNotice("已复制反馈文本"),
      () => setNotice("复制失败")
    );
  };

  return (
    <section className="tool-detail" aria-label="经验详情">
      <header className="tool-detail-head">
        <Avatar name={authorName(view)} />
        <div className="tool-detail-title">
          <span className="tool-author">{authorName(view)}</span>
          <span className="tool-meta">
            {timeLabel(view)} · {seat.applies_to.versions ?? conditionsLabel(view)}
          </span>
        </div>
        <span className="tool-tag">{modeLabel(view)}</span>
        {table ? (
          <span className="tool-tag">{tableConfirmed ? "已确认圆桌" : "草稿圆桌"}</span>
        ) : null}
        {seat.author?.verified === true ? null : (
          <span className="tool-tag warn">未取得本人确认</span>
        )}
      </header>

      <blockquote className="tool-quote">
        {view.original.text ?? view.overview.text ?? "概述"}
      </blockquote>
      {view.original.isOverview ? <p className="tool-note">概述</p> : null}
      {stalenessLabel(view) ? (
        <p className="tool-note warn">{stalenessLabel(view)}</p>
      ) : null}
      {view.selectionReason ? (
        <p className="tool-note">入选理由：{view.selectionReason}</p>
      ) : null}

      {table && table.consensus.length > 0 ? (
        <div className="tool-block">
          <h3>共识</h3>
          {table.consensus.map((entry) => (
            <p key={entry.statement}>
              {entry.statement} · {new Set(entry.supported_by).size} 席支持
            </p>
          ))}
        </div>
      ) : null}

      {table && table.disagreements.length > 0 ? (
        <div className="tool-block">
          <h3>分歧</h3>
          {table.disagreements.map((entry) => (
            <div key={entry.question}>
              <p>{entry.question}</p>
              <ul>
                {entry.positions.map((position) => (
                  <li key={position.seat_id}>
                    {position.stance} · {position.condition}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : table ? (
        <div className="tool-block">
          <h3>分歧</h3>
          <p>这桌暂无分歧</p>
        </div>
      ) : null}

      <div className="tool-actions">
        {table && !tableConfirmed ? (
          <button
            type="button"
            className="tool-btn primary"
            onClick={() => {
              setNotice(
                onConfirmTable()
                  ? "圆桌已确认"
                  : "至少需要 3 条可核验来源才能确认"
              );
            }}
          >
            确认圆桌
          </button>
        ) : null}
        {table && tableConfirmed ? (
          <button
            type="button"
            className="tool-btn"
            onClick={() => {
              setNotice(onToggleFavorite() ? "收藏状态已更新" : "收藏失败");
            }}
          >
            {tableFavorite ? "取消收藏" : "收藏"}
          </button>
        ) : null}
        <button
          type="button"
          className={`tool-btn ${adopted ? "" : "primary"}`}
          onClick={onToggleAdopt}
        >
          {adopted ? "取消采纳" : "采纳"}
        </button>
        <button
          type="button"
          className="tool-btn"
          onClick={() => setPracticeOpen((value) => !value)}
        >
          我试过
        </button>
        <button
          type="button"
          className="tool-btn"
          onClick={write}
          disabled={!practiced || !view.canonicalUrl}
        >
          写经验
        </button>
        <button
          type="button"
          className="tool-btn"
          onClick={generateFeedback}
          disabled={!practiced || !view.canonicalUrl}
        >
          生成反馈文本
        </button>
        {view.canonicalUrl ? (
          <button
            type="button"
            className="tool-btn link"
            onClick={() => void open()}
            aria-label="打开原文"
          >
            打开原文
          </button>
        ) : (
          <span className="tool-note">原文链接不可用</span>
        )}
      </div>

      {practiceOpen ? (
        <form
          className="tool-practice"
          onSubmit={(event) => {
            event.preventDefault();
            submitPractice();
          }}
        >
          <label className="tool-field">
            <span>结果</span>
            <select
              value={result}
              onChange={(event) => setResult(event.target.value as PracticeResult)}
            >
              <option value="useful">有用</option>
              <option value="partial">部分有效</option>
              <option value="not_useful">没解决</option>
            </select>
          </label>
          <label className="tool-field">
            <span>环境</span>
            <input
              type="text"
              value={environment}
              onChange={(event) => setEnvironment(event.target.value)}
              placeholder="版本，可留空"
            />
          </label>
          <label className="tool-field">
            <span>成本</span>
            <input
              type="text"
              value={cost}
              onChange={(event) => setCost(event.target.value)}
              placeholder="耗时，可留空"
            />
          </label>
          <label className="tool-check">
            <input
              type="checkbox"
              checked={attested}
              onChange={(event) => setAttested(event.target.checked)}
            />
            <span>我已按步骤实际试过</span>
          </label>
          <button type="submit" className="tool-btn primary">
            保存实践
          </button>
        </form>
      ) : null}

      <p className="tool-note">
        {practiceRecords.length} 条本地实践
        {latest ? ` · 最近：${RESULT_LABELS[latest.result]}` : ""}
        {latest
          ? ` · ${latest.verification === "TASK_VERIFIED" ? "任务已验证" : "用户自报"}`
          : ""}
      </p>

      {feedbackText !== null ? (
        <div className="tool-feedback">
          <div className="tool-draft-head">
            <strong>反馈文本</strong>
            <span>由你决定是否回到原回答之下</span>
            <button type="button" className="tool-link" onClick={copyFeedback}>
              复制反馈文本
            </button>
          </div>
          <textarea
            value={feedbackText}
            onChange={(event) => setFeedbackText(event.target.value)}
            aria-label="反馈文本"
          />
          <p className="tool-note">
            系统不自动发布、不自动评论、不自动私信；文本不保存，重新打开后需重新生成。
          </p>
        </div>
      ) : null}

      {draft ? (
        <div className="tool-draft">
          <div className="tool-draft-head">
            <strong>回答草稿</strong>
            <span>看山整理，请核对后发布</span>
            <button type="button" className="tool-link" onClick={copy}>
              复制
            </button>
          </div>
          <textarea
            value={draft}
            aria-label="回答草稿"
            onChange={(event) => onDraftChange(event.target.value)}
          />
        </div>
      ) : null}

      {notice ? (
        <p className="tool-note" role="status">
          {notice}
        </p>
      ) : null}
    </section>
  );
}
