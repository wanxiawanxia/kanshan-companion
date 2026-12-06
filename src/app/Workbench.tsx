import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useMemo, useState } from "react";

import { useLiveChat } from "../chat/useLiveChat";
import type { MemoryRecallHit } from "../memory";
import idleUrl from "../shell/assets/kanshan/static/idle.png";
import { resolveCompanionAsset } from "../shell/character";
import { AskPage } from "./AskPage";
import { ExperienceDetail } from "./ExperienceDetail";
import { ExperienceList } from "./ExperienceList";
import { PracticePage } from "./PracticePage";
import { ReturnPage } from "./ReturnPage";
import { interestFact, practiceFact } from "./memoryFacts";
import { buildMemoryContext, mergeContext } from "./memoryRecall";
import { SettingsDrawer } from "./SettingsDrawer";
import { ToolTopBar } from "./ToolTopBar";
import {
  authorName,
  filterItems,
  itemTitle,
  reconcileSelectedId,
  type FilterId,
  type StageId,
  type ToolItem
} from "./toolState";
import { draftForCard } from "./drafts";
import { useMemory } from "./useMemory";
import { useTaskCore } from "../taskCore/useTaskCore";
import { useWorkspaceState } from "./useWorkspaceState";
import { sampleQuestion } from "./workspace";
import "./tool.css";

const VERSION = "v0.3.4 · 四页工作台 + 真实知乎 + 回流记录";

function buildContext(item: ToolItem): string {
  const { view, seat, card } = item;
  const excerpt =
    card.claim.length > 800 ? `${card.claim.slice(0, 800)}…` : card.claim;
  return [
    `答主：${authorName(view)}`,
    `时间：${view.time.value ?? "时间未知"}`,
    `适用：${seat.applies_to.versions ?? "条件未说明"}`,
    `原文：${excerpt}`,
    `链接：${view.canonicalUrl ?? "无"}`
  ].join("\n");
}

export function Workbench() {
  const ws = useWorkspaceState();
  const chat = useLiveChat();
  const memory = useMemory();
  const tasks = useTaskCore("main");
  const [filter, setFilter] = useState<FilterId>("all");
  const [stage, setStage] = useState<StageId>("ask");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [contextLabel, setContextLabel] = useState<string | null>(null);
  const [memoryHits, setMemoryHits] = useState<readonly MemoryRecallHit[]>([]);

  // 提问框的内容只用于对话与检索，不再当作经验页的搜索词：
  // 二者混用会让“最近经验”与经验页显示不一致（提问文本命中不了经验卡时，经验页会空）。
  const filteredItems = useCallback(
    (nextFilter: FilterId) =>
      filterItems(ws.items, nextFilter, ws.adopted, ws.practiced),
    [ws.items, ws.adopted, ws.practiced]
  );
  const visible = useMemo(() => filteredItems(filter), [filteredItems, filter]);
  const effectiveSelectedId = reconcileSelectedId(visible, selectedId);
  const selected =
    visible.find((item) => item.id === effectiveSelectedId) ?? null;

  const handleQueryChange = useCallback(
    (value: string) => {
      chat.setDraft(value);
    },
    [chat]
  );

  const handleFilterChange = useCallback(
    (nextFilter: FilterId) => {
      setSelectedId((current) =>
        reconcileSelectedId(filteredItems(nextFilter), current)
      );
      setFilter(nextFilter);
    },
    [filteredItems]
  );

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;
    void listen<unknown>("workbench-navigate-v1", (event) => {
      const payload = event.payload;
      if (typeof payload !== "object" || payload === null) return;
      if ((payload as { page?: unknown }).page === "settings") {
        setDrawerOpen(true);
      }
    })
      .then((stop) => {
        if (active) {
          unlisten = stop;
        } else {
          stop();
        }
      })
      .catch(() => {});
    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  const lastUserMessage = [...chat.messages]
    .reverse()
    .find((message) => message.role === "user");

  const pet = resolveCompanionAsset(chat.presentation.asset, chat.reducedMotion);

  const onProcess = useCallback(async () => {
    if (!selected) return;
    setContextLabel(`${authorName(selected.view)} · ${itemTitle(selected)}`);
    const hits = memory.recall(chat.draft);
    setMemoryHits(hits);
    await chat.send(
      mergeContext(buildContext(selected), buildMemoryContext(hits))
    );
  }, [selected, chat, memory]);

  const onIgnoreMemory = useCallback(
    (memoryId: string) => {
      memory.ignore(memoryId);
      setMemoryHits((current) =>
        current.filter((hit) => hit.memoryId !== memoryId)
      );
    },
    [memory]
  );

  if (!ws.loaded) {
    return (
      <main className="tool-loading" role="alert">
        {ws.loadError ? (
          <>
            <p>经验加载失败，请重试。</p>
            <button type="button" className="tool-btn" onClick={ws.retryLoad}>
              重试加载
            </button>
          </>
        ) : (
          "加载经验…"
        )}
      </main>
    );
  }

  return (
    <div className="tool-shell">
      <ToolTopBar
        stage={stage}
        model={chat.model}
        petSource={pet.source}
        onStageChange={setStage}
        onOpenSettings={() => setDrawerOpen(true)}
      />

      {stage === "ask" ? (
        <AskPage
          chat={chat}
          contextLabel={contextLabel}
          canProcess={selected !== null}
          memoryHits={memoryHits}
          items={ws.items}
          tables={ws.workspace?.store ?? null}
          exampleQuestion={ws.workspace ? sampleQuestion(ws.workspace) : ""}
          task={tasks.current}
          taskAvailable={tasks.available}
          taskBusy={tasks.busy}
          taskError={tasks.error}
          canEscalate={selected !== null && lastUserMessage !== undefined}
          pendingMemory={memory.pending.length}
          onIgnoreMemory={onIgnoreMemory}
          onProcess={() => void onProcess()}
          onQueryChange={handleQueryChange}
          onOpenSettings={() => setDrawerOpen(true)}
          onLiveSearch={() => void ws.searchLive(chat.draft)}
          liveLoading={ws.liveLoading}
          liveError={ws.liveError}
          liveNotice={ws.liveNotice}
          liveVersion={ws.liveVersion}
          onInterest={(interest) => memory.propose(interestFact(interest))}
          onExample={(question) => handleQueryChange(question)}
          onSelectExperience={(id) => {
            setSelectedId(id);
            setStage("experience");
          }}
          onEscalate={() => {
            if (!selected || !lastUserMessage) return;
            void tasks.escalate({
              sessionId: lastUserMessage.sessionId,
              messageId: lastUserMessage.clientMessageId ?? lastUserMessage.messageId,
              moduleVersion: `snapshot:${selected.seat.seat_revision}`,
              mode: "workbench"
            });
          }}
          onStartPreflight={(taskId) => void tasks.startPreflight(taskId)}
          taskPlan={tasks.plan}
          onGeneratePlan={(taskId) => void tasks.generatePlan(taskId)}
          taskExecution={tasks.execution}
          onExecuteReadOnly={(taskId) => void tasks.executeReadOnly(taskId)}
          onRefreshTask={tasks.refresh}
          onCancelTask={(taskId) => void tasks.cancel(taskId)}
          onRetryTask={(taskId) => void tasks.retry(taskId)}
        />
      ) : null}

      {stage === "experience" ? (
        <main className="experience-stage">
          <aside className="experience-rail">
            <ExperienceList
              items={ws.items}
              filter={filter}
              selectedId={effectiveSelectedId}
              adopted={ws.adopted}
              practiced={ws.practiced}
              onFilter={handleFilterChange}
              onSelect={setSelectedId}
            />
            {ws.persistFailed ? (
              <p className="tool-note warn">本次状态未保存</p>
            ) : null}
            <div className="rail-companion" aria-hidden="true">
              <img src={idleUrl} alt="" />
              <span>
                看山在整理这张桌
                <br />
                只保留可核验来源
              </span>
            </div>
          </aside>
          <ExperienceDetail
            key={selected?.id ?? "none"}
            item={selected}
            table={ws.workspace?.table ?? null}
            adopted={selected ? ws.adopted.includes(selected.id) : false}
            practiced={selected ? ws.practiced.includes(selected.id) : false}
            tableConfirmed={
              ws.workspace?.table
                ? ws.roundtables.confirmed.includes(ws.workspace.table.id)
                : false
            }
            tableFavorite={
              ws.workspace?.table
                ? ws.roundtables.favorites.includes(ws.workspace.table.id)
                : false
            }
            grantedCapabilities={
              ws.workspace?.table
                ? (ws.roundtables.grants[ws.workspace.table.id] ?? [])
                : []
            }
            onEnableCapabilities={(capabilities) =>
              ws.workspace?.table
                ? ws.enableTableCapabilities(ws.workspace.table.id, capabilities)
                : false
            }
            onDisableCapabilities={() =>
              ws.workspace?.table
                ? ws.disableTableCapabilities(ws.workspace.table.id)
                : false
            }
            onConfirmTable={() =>
              ws.workspace?.table ? ws.confirmTable(ws.workspace.table.id) : false
            }
            onToggleFavorite={() =>
              ws.workspace?.table ? ws.toggleFavorite(ws.workspace.table.id) : false
            }
            onToggleAdopt={() => {
              if (selected) ws.toggleAdopt(selected.id);
            }}
            onGoPractice={() => setStage("practice")}
            onGoReturn={() => setStage("return")}
          />
        </main>
      ) : null}

      {stage === "practice" ? (
        <PracticePage
          item={selected}
          practiceRecords={selected ? ws.listPractice(selected.id) : []}
          allRecords={ws.feedback.records}
          onDeletePractice={ws.deletePractice}
          onGoExperience={() => setStage("experience")}
          onSubmitPractice={(input) => {
            if (!selected) return false;
            const saved = ws.submitPractice({ cardId: selected.id, ...input });
            if (!saved) return false;
            const record = ws.listPractice(selected.id)[0];
            if (record) memory.propose(practiceFact(record, selected));
            return true;
          }}
        />
      ) : null}

      {stage === "return" ? (
        <ReturnPage
          item={selected}
          practiceRecords={selected ? ws.listPractice(selected.id) : []}
          draft={selected ? draftForCard(ws.drafts, selected.id) : null}
          feedbacks={ws.feedbacks}
          onDraftChange={(value) => {
            if (selected) ws.setDraft(selected.id, value);
          }}
          onClearDraft={() => {
            if (selected) ws.clearDraft(selected.id);
          }}
          onSaveFeedback={ws.saveFeedback}
          onDeleteFeedback={ws.deleteFeedback}
          onGoPractice={() => setStage("practice")}
        />
      ) : null}
      <SettingsDrawer
        key={drawerOpen ? "open" : "closed"}
        open={drawerOpen}
        model={chat.model}
        version={VERSION}
        memory={memory}
        legacyDraft={ws.legacyDraft}
        onDiscardLegacyDraft={ws.discardLegacyDraft}
        onClose={() => setDrawerOpen(false)}
        onModelChange={() => {
          void chat.refresh();
        }}
        onClearData={ws.clearAll}
        onChatHistoryCleared={() => void chat.refresh()}
      />
    </div>
  );
}
