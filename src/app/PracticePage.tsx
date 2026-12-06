import { useState } from "react";

import workingUrl from "../shell/assets/kanshan/static/working.png";
import type { PracticeFeedback, PracticeResult } from "../experience/feedback";
import {
  authorName,
  conditionsLabel,
  itemTitle,
  modeLabel,
  timeLabel,
  type ToolItem
} from "./toolState";

const RESULT_LABELS: Record<PracticeResult, string> = {
  useful: "有用",
  partial: "部分有效",
  not_useful: "没解决"
};

interface PracticePageProps {
  readonly item: ToolItem | null;
  readonly practiceRecords: readonly PracticeFeedback[];
  readonly onGoExperience: () => void;
  readonly onSubmitPractice: (input: {
    readonly result: PracticeResult;
    readonly environment: string | null;
    readonly cost: string | null;
    readonly attested: boolean;
  }) => boolean;
}

export function PracticePage({
  item,
  practiceRecords,
  onGoExperience,
  onSubmitPractice
}: PracticePageProps) {
  const [result, setResult] = useState<PracticeResult>("useful");
  const [environment, setEnvironment] = useState("");
  const [cost, setCost] = useState("");
  const [attested, setAttested] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  if (!item) {
    return (
      <main className="stage-empty">
        <p>先从经验页选一条经验，再记录实践。</p>
        <button type="button" className="tool-btn primary" onClick={onGoExperience}>
          去经验页
        </button>
      </main>
    );
  }

  const submit = () => {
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
    if (ok) setAttested(false);
  };

  return (
    <main className="practice-page">
      <div className="stage-hero">
        <div>
          <div className="ask-kicker">看山 · 实践</div>
          <h1>这条经验，实际好用吗？</h1>
          <p className="ask-lede">只记录你真正试过的结果。没有试过就不保存。</p>
        </div>
        <div className="stage-companion" aria-hidden="true">
          <span className="ask-bubble">只记你真的试过的。</span>
          <img src={workingUrl} alt="" />
        </div>
      </div>

      <div className="practice-layout">
        <form
          className="practice-form-card"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <label className="practice-field">
            <span>结果</span>
            <div className="practice-segmented">
              {(Object.keys(RESULT_LABELS) as PracticeResult[]).map((value) => (
                <button
                  key={value}
                  type="button"
                  className={result === value ? "on" : undefined}
                  onClick={() => setResult(value)}
                >
                  {RESULT_LABELS[value]}
                </button>
              ))}
            </div>
          </label>
          <div className="practice-row">
            <label className="practice-field">
              <span>环境</span>
              <input
                type="text"
                value={environment}
                onChange={(event) => setEnvironment(event.target.value)}
                placeholder="版本，可留空"
              />
            </label>
            <label className="practice-field">
              <span>成本</span>
              <input
                type="text"
                value={cost}
                onChange={(event) => setCost(event.target.value)}
                placeholder="耗时，可留空"
              />
            </label>
          </div>
          <label className="tool-check">
            <input
              type="checkbox"
              checked={attested}
              onChange={(event) => setAttested(event.target.checked)}
            />
            <span>我已按步骤实际试过</span>
          </label>
          <button type="submit" className="tool-btn primary practice-submit">
            保存实践
          </button>
          {notice ? <p className="tool-note">{notice}</p> : null}
        </form>

        <aside className="practice-context">
          <span className="context-kicker">本次经验</span>
          <h2>{itemTitle(item)}</h2>
          <p>
            {authorName(item.view)} · {modeLabel(item.view)} · {timeLabel(item.view)}
          </p>
          <div className="practice-quote">
            {item.card.claim.slice(0, 180)}
            {item.card.claim.length > 180 ? "…" : ""}
          </div>
          <div className="practice-tags">
            <span className="tool-tag">{conditionsLabel(item.view)}</span>
          </div>
          <button type="button" className="tool-link" onClick={onGoExperience}>
            回到经验
          </button>
        </aside>
      </div>

      <section className="practice-history">
        <div className="ask-section-head">
          <h2>实践记录</h2>
          <span>{practiceRecords.length} 条本地记录</span>
        </div>
        {practiceRecords.length === 0 ? (
          <p className="tool-note">还没有记录。</p>
        ) : (
          <div className="practice-record-list">
            {practiceRecords.map((record) => (
              <div key={record.feedbackId} className="practice-record">
                <strong>{record.environment ?? "环境未填写"}</strong>
                <span>{record.cost ?? "成本未填写"} · 用户自报</span>
                <span className="tool-tag ok">{RESULT_LABELS[record.result]}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
