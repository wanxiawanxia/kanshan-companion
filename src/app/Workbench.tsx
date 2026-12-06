import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useMemo, useState } from "react";

import { useLiveChat } from "../chat/useLiveChat";
import type { MemoryRecallHit } from "../memory";
import { resolveCompanionAsset } from "../shell/character";
import { AskPanel } from "./AskPanel";
import { ExperienceDetail } from "./ExperienceDetail";
import { ExperienceList } from "./ExperienceList";
import { TaskPanel } from "./TaskPanel";
import { interestFact, practiceFact } from "./memoryFacts";
import { buildMemoryContext, mergeContext } from "./memoryRecall";
import { OnboardingPanel } from "./OnboardingPanel";
import { SettingsDrawer } from "./SettingsDrawer";
import { ToolTopBar } from "./ToolTopBar";
import {
  authorName,
  deriveStage,
  filterItems,
  itemTitle,
  matchesQuery,
  reconcileSelectedId,
  type FilterId,
  type ToolItem
} from "./toolState";
import { draftForCard } from "./drafts";
import { useMemory } from "./useMemory";
import { useTaskCore } from "../taskCore/useTaskCore";
import { useWorkspaceState } from "./useWorkspaceState";
import { sampleQuestion } from "./workspace";
import "./tool.css";

const VERSION = "v0.3.2 · 真实知乎 + Blender MCP + 经验圆桌";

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
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [contextLabel, setContextLabel] = useState<string | null>(null);
  const [memoryHits, setMemoryHits] = useState<readonly MemoryRecallHit[]>([]);

  const itemsFor = useCallback(
    (query: string, nextFilter: FilterId) =>
      filterItems(ws.items, nextFilter, ws.adopted, ws.practiced).filter((item) =>
        matchesQuery(item, query)
      ),
    [ws.items, ws.adopted, ws.practiced]
  );
  const visible = useMemo(
    () => itemsFor(chat.draft, filter),
    [itemsFor, chat.draft, filter]
  );
  const effectiveSelectedId = reconcileSelectedId(visible, selectedId);
  const selected =
    visible.find((item) => item.id === effectiveSelectedId) ?? null;

  const handleQueryChange = useCallback(
    (value: string) => {
      setSelectedId((current) =>
        reconcileSelectedId(itemsFor(value, filter), current)
      );
      chat.setDraft(value);
    },
    [chat, itemsFor, filter]
  );

  const handleFilterChange = useCallback(
    (nextFilter: FilterId) => {
      setSelectedId((current) =>
        reconcileSelectedId(itemsFor(chat.draft, nextFilter), current)
      );
      setFilter(nextFilter);
    },
    [chat.draft, itemsFor]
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

  const stage = deriveStage({
    adopted: ws.adopted,
    practiced: ws.practiced,
    hasDraft: Object.values(ws.drafts).some((draft) => draft.trim().length > 0)
  });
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
        onOpenSettings={() => setDrawerOpen(true)}
      />
      <main className="tool-main">
        <div className="tool-left">
          {ws.workspace ? (
            <OnboardingPanel
              tables={ws.workspace.store}
              exampleQuestion={sampleQuestion(ws.workspace)}
              onInterest={(interest) => memory.propose(interestFact(interest))}
              onExample={(question) => handleQueryChange(question)}
            />
          ) : null}
          <AskPanel
            chat={chat}
            contextLabel={contextLabel}
            canProcess={selected !== null}
            memoryHits={memoryHits}
            onIgnoreMemory={onIgnoreMemory}
            onProcess={() => void onProcess()}
            onQueryChange={handleQueryChange}
            onOpenSettings={() => setDrawerOpen(true)}
            onLiveSearch={() => void ws.searchLive(chat.draft)}
            liveLoading={ws.liveLoading}
            liveError={ws.liveError}
          />
          <TaskPanel
            task={tasks.current}
            available={tasks.available}
            busy={tasks.busy}
            error={tasks.error}
            canEscalate={selected !== null && lastUserMessage !== undefined}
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
            plan={tasks.plan}
            onGeneratePlan={(taskId) => void tasks.generatePlan(taskId)}
            execution={tasks.execution}
            onExecuteReadOnly={(taskId) => void tasks.executeReadOnly(taskId)}
            onRefreshTask={tasks.refresh}
            onCancel={(taskId) => void tasks.cancel(taskId)}
            onRetry={(taskId) => void tasks.retry(taskId)}
          />
          <ExperienceList
            items={ws.items}
            filter={filter}
            query={chat.draft}
            selectedId={effectiveSelectedId}
            adopted={ws.adopted}
            practiced={ws.practiced}
            onFilter={handleFilterChange}
            onSelect={setSelectedId}
          />
          {memory.pending.length > 0 ? (
            <button
              type="button"
              className="tool-link tool-memory-strip"
              onClick={() => setDrawerOpen(true)}
            >
              {memory.pending.length} 条记忆待确认
            </button>
          ) : null}
          {ws.persistFailed ? (
            <p className="tool-note warn">本次状态未保存</p>
          ) : null}
        </div>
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
          practiceRecords={selected ? ws.listPractice(selected.id) : []}
          draft={selected ? draftForCard(ws.drafts, selected.id) : null}
          onConfirmTable={() =>
            ws.workspace?.table ? ws.confirmTable(ws.workspace.table.id) : false
          }
          onToggleFavorite={() =>
            ws.workspace?.table ? ws.toggleFavorite(ws.workspace.table.id) : false
          }
          onToggleAdopt={() => {
            if (selected) ws.toggleAdopt(selected.id);
          }}
          onSubmitPractice={(input) => {
            if (!selected) return false;
            const saved = ws.submitPractice({ cardId: selected.id, ...input });
            if (!saved) return false;
            const record = ws.listPractice(selected.id)[0];
            if (record) memory.propose(practiceFact(record, selected));
            return true;
          }}
          onDraftChange={(value) => {
            if (selected) ws.setDraft(selected.id, value);
          }}
        />
      </main>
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
