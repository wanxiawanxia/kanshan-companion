import { useEffect, useRef } from "react";

import helloUrl from "../shell/assets/kanshan/static/hello.png";
import type { LiveChatView } from "../chat/useLiveChat";
import type { MemoryRecallHit } from "../memory";
import type { TaskView } from "../taskCore/protocol";
import type { RoundtableStore } from "../roundtable";
import { AskPanel } from "./AskPanel";
import { OnboardingPanel } from "./OnboardingPanel";
import { TaskPanel } from "./TaskPanel";
import {
  authorName,
  itemTitle,
  modeLabel,
  timeLabel,
  type ToolItem
} from "./toolState";

interface AskPageProps {
  readonly chat: LiveChatView;
  readonly contextLabel: string | null;
  readonly canProcess: boolean;
  readonly memoryHits: readonly MemoryRecallHit[];
  readonly items: readonly ToolItem[];
  readonly tables: RoundtableStore | null;
  readonly exampleQuestion: string;
  readonly task: TaskView | null;
  readonly taskAvailable: boolean;
  readonly taskBusy: boolean;
  readonly taskError: string | null;
  readonly canEscalate: boolean;
  readonly pendingMemory: number;
  readonly onIgnoreMemory: (memoryId: string) => void;
  readonly onProcess: () => void;
  readonly onQueryChange: (value: string) => void;
  readonly onOpenSettings: () => void;
  readonly onLiveSearch: () => void;
  readonly liveLoading: boolean;
  readonly liveError: string | null;
  readonly liveNotice: string | null;
  readonly liveVersion: number;
  readonly onInterest: (interest: string) => void;
  readonly onExample: (question: string) => void;
  readonly onSelectExperience: (id: string) => void;
  readonly onEscalate: () => void;
  readonly onStartPreflight: (taskId: string) => void;
  readonly onGeneratePlan: (taskId: string) => void;
  readonly onExecuteReadOnly: (taskId: string) => void;
  readonly onRefreshTask: () => Promise<void>;
  readonly onCancelTask: (taskId: string) => void;
  readonly onRetryTask: (taskId: string) => void;
  readonly taskPlan: Parameters<typeof TaskPanel>[0]["plan"];
  readonly taskExecution: Parameters<typeof TaskPanel>[0]["execution"];
}

export function AskPage({
  chat,
  contextLabel,
  canProcess,
  memoryHits,
  items,
  tables,
  exampleQuestion,
  task,
  taskAvailable,
  taskBusy,
  taskError,
  canEscalate,
  pendingMemory,
  onIgnoreMemory,
  onProcess,
  onQueryChange,
  onOpenSettings,
  onLiveSearch,
  liveLoading,
  liveError,
  liveNotice,
  liveVersion,
  onInterest,
  onExample,
  onSelectExperience,
  onEscalate,
  onStartPreflight,
  onGeneratePlan,
  onExecuteReadOnly,
  onRefreshTask,
  onCancelTask,
  onRetryTask,
  taskPlan,
  taskExecution
}: AskPageProps) {
  const recentRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (liveVersion <= 0) return;
    const node = recentRef.current;
    if (!node) return;
    const reduced =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const frame = window.requestAnimationFrame(() => {
      node.scrollIntoView({
        behavior: reduced ? "auto" : "smooth",
        block: "start"
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [liveVersion]);

  return (
    <main className="ask-page">
      <div className="ask-hero">
        <div className="ask-hero-copy">
          <div className="ask-kicker">看山 · 提问</div>
          <h1>今天想解决什么？</h1>
          <p className="ask-lede">
            说说你卡在哪。看山会先找可核验的经验，再决定要不要动手。
          </p>
        </div>
        <div className="ask-companion" aria-hidden="true">
          <span className="ask-bubble">先问清楚，再动手。</span>
          <img src={helloUrl} alt="" />
        </div>
      </div>

      {tables ? (
        <OnboardingPanel
          tables={tables}
          exampleQuestion={exampleQuestion}
          onInterest={onInterest}
          onExample={onExample}
        />
      ) : null}

      <AskPanel
        chat={chat}
        contextLabel={contextLabel}
        canProcess={canProcess}
        memoryHits={memoryHits}
        onIgnoreMemory={onIgnoreMemory}
        onProcess={onProcess}
        onQueryChange={onQueryChange}
        onOpenSettings={onOpenSettings}
        onLiveSearch={onLiveSearch}
        liveLoading={liveLoading}
        liveError={liveError}
        liveNotice={liveNotice}
      />

      {items.length > 0 ? (
        <section className="ask-recent" aria-label="最近经验" ref={recentRef}>
          <div className="ask-section-head">
            <h2>最近经验</h2>
            <span>来自当前工作台 · {items.length} 条</span>
          </div>
          <div className="ask-index">
            {items.slice(0, 4).map((item) => (
              <button
                key={item.id}
                type="button"
                className="ask-index-row"
                onClick={() => onSelectExperience(item.id)}
              >
                <span className="ask-index-main">
                  <strong>{itemTitle(item)}</strong>
                  <span>
                    {authorName(item.view)} · {timeLabel(item.view)} ·{" "}
                    {item.seat.applies_to.versions ?? "条件未说明"}
                  </span>
                </span>
                <span className="ask-index-side">
                  {modeLabel(item.view)}
                  <span aria-hidden="true">›</span>
                </span>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      <div className="ask-secondary">
        {pendingMemory > 0 ? (
          <button
            type="button"
            className="tool-link"
            onClick={onOpenSettings}
          >
            {pendingMemory} 条记忆待确认
          </button>
        ) : null}
        <TaskPanel
          task={task}
          available={taskAvailable}
          busy={taskBusy}
          error={taskError}
          canEscalate={canEscalate}
          onEscalate={onEscalate}
          onStartPreflight={onStartPreflight}
          plan={taskPlan}
          onGeneratePlan={onGeneratePlan}
          execution={taskExecution}
          onExecuteReadOnly={onExecuteReadOnly}
          onRefreshTask={onRefreshTask}
          onCancel={onCancelTask}
          onRetry={onRetryTask}
        />
      </div>
    </main>
  );
}
