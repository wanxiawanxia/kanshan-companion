import { useRef, useState } from "react";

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

function submittedLabel(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("zh-CN");
}

function PracticeRecordCard({
  record,
  onDelete
}: {
  readonly record: PracticeFeedback;
  readonly onDelete: (feedbackId: string) => boolean;
}) {
  const [confirming, setConfirming] = useState(false);
  const [failed, setFailed] = useState(false);

  return (
    <details className="practice-record">
      <summary>
        <strong>{record.cardTitle ?? record.cardId}</strong>
        <span className="tool-tag ok">{RESULT_LABELS[record.result]}</span>
        <span>{submittedLabel(record.submittedAt)}</span>
        <span>用户自报</span>
      </summary>
      <div className="practice-record-body">
        <p>
          <b>结果：</b>
          {RESULT_LABELS[record.result]}
        </p>
        <p>
          <b>环境：</b>
          {record.environment ?? "未填写"}
        </p>
        <p>
          <b>成本：</b>
          {record.cost ?? "未填写"}
        </p>
        <p>
          <b>具体记录：</b>
          {record.note ?? "未填写"}
        </p>
        <p>
          <b>条件：</b>
          {record.conditions.length > 0 ? record.conditions.join("；") : "条件未说明"}
        </p>
        <p>
          <b>经验 ID：</b>
          {record.cardId}
        </p>
        <p>
          <b>来源：</b>
          {record.verification === "TASK_VERIFIED" ? "任务验证" : "用户自报"}
        </p>
        <div className="practice-record-actions">
          {confirming ? (
            <>
              <span>删除后无法恢复，经验与任务不受影响。</span>
              <button
                type="button"
                className="tool-btn danger"
                onClick={() => {
                  if (!onDelete(record.feedbackId)) setFailed(true);
                }}
              >
                确认删除
              </button>
              <button
                type="button"
                className="tool-btn"
                onClick={() => setConfirming(false)}
              >
                取消
              </button>
            </>
          ) : (
            <button
              type="button"
              className="tool-link danger"
              onClick={() => {
                setFailed(false);
                setConfirming(true);
              }}
            >
              删除记录
            </button>
          )}
          {failed ? <span className="tool-error">删除失败，记录仍在</span> : null}
        </div>
      </div>
    </details>
  );
}

interface PracticePageProps {
  readonly item: ToolItem | null;
  readonly practiceRecords: readonly PracticeFeedback[];
  readonly allRecords: readonly PracticeFeedback[];
  readonly onDeletePractice: (feedbackId: string) => boolean;
  readonly onGoExperience: () => void;
  readonly onSubmitPractice: (input: {
    readonly result: PracticeResult;
    readonly environment: string | null;
    readonly cost: string | null;
    readonly note: string | null;
    readonly cardTitle: string;
    readonly conditions: readonly string[];
    readonly attested: boolean;
  }) => boolean;
}

export function PracticePage({
  item,
  practiceRecords,
  allRecords,
  onDeletePractice,
  onGoExperience,
  onSubmitPractice
}: PracticePageProps) {
  const [result, setResult] = useState<PracticeResult>("useful");
  const [environment, setEnvironment] = useState("");
  const [cost, setCost] = useState("");
  const [note, setNote] = useState("");
  const [attested, setAttested] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const historyRef = useRef<HTMLElement | null>(null);

  if (!item) {
    return (
      <main className="practice-page">
        <section className="practice-history">
          <div className="ask-section-head">
            <h2>实践记录</h2>
            <span>{allRecords.length} 条本地记录</span>
          </div>
          <p className="tool-note">
            当前没有选中经验。实时圆桌重启后会消失，但已保存的实践记录仍保留在下方。
          </p>
          {allRecords.length === 0 ? (
            <p className="tool-note">还没有记录。</p>
          ) : (
            <div className="practice-record-list">
              {allRecords.map((record) => (
                <PracticeRecordCard
                  key={record.feedbackId}
                  record={record}
                  onDelete={onDeletePractice}
                />
              ))}
            </div>
          )}
          <button type="button" className="tool-btn primary" onClick={onGoExperience}>
            去经验页
          </button>
        </section>
      </main>
    );
  }

  const latest = practiceRecords[0];

  const submit = () => {
    if (!attested) {
      setNotice("先确认你已实际试过");
      return;
    }
    const ok = onSubmitPractice({
      result,
      environment: environment.trim() || null,
      cost: cost.trim() || null,
      note: note.trim() || null,
      cardTitle: itemTitle(item),
      conditions:
        item.view.conditions.kind === "stated"
          ? [...item.view.conditions.items]
          : [],
      attested: true
    });
    setNotice(ok ? "实践记录已保存" : "未通过实践校验");
    if (ok) {
      setAttested(false);
      setNote("");
      window.setTimeout(() => {
        historyRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 50);
    }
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
          <label className="practice-field">
            <span>具体记录</span>
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="你具体做了什么、卡在哪、结果如何，可留空"
              rows={3}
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
          <button type="submit" className="tool-btn primary practice-submit">
            保存实践
          </button>
          {notice ? <p className="tool-note">{notice}</p> : null}
          {latest ? (
            <p className="practice-last">
              最近记录：{latest.environment ?? "环境未填写"} ·{" "}
              {latest.cost ?? "成本未填写"} · {RESULT_LABELS[latest.result]}
              {latest.note ? ` · ${latest.note}` : ""}
            </p>
          ) : null}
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

      <section className="practice-history" ref={historyRef}>
        <div className="ask-section-head">
          <h2>实践记录</h2>
          <span>{practiceRecords.length} 条本地记录</span>
        </div>
        {practiceRecords.length === 0 ? (
          <p className="tool-note">还没有记录。</p>
        ) : (
          <div className="practice-record-list">
            {practiceRecords.map((record) => (
              <PracticeRecordCard
                key={record.feedbackId}
                record={record}
                onDelete={onDeletePractice}
              />
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
