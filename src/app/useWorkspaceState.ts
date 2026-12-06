import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  createFeedbackStore,
  type FeedbackSnapshot,
  type PracticeFeedback,
  type PracticeResult
} from "../experience/feedback";
import { removeCardDraft, setCardDraft } from "./drafts";
import { buildToolItems, type ToolItem } from "./toolState";
import {
  createDemoWorkspace,
  createLiveWorkspace,
  demoLegacyCardIds,
  liveSearchNotice,
  tryLoadWorkspace,
  type DemoWorkspace
} from "./workspace";
import {
  DEFAULT_WORKSPACE_STATE,
  WORKSPACE_STORAGE_KEY,
  browserWorkspaceStorage,
  loadWorkspaceState,
  removeFeedbackRecord,
  saveWorkspaceState,
  updateWorkspaceState,
  upsertFeedbackRecord,
  type RoundtableSnapshot,
  type SavedFeedbackRecord,
  type WorkspacePatch
} from "./workspaceStorage";

export interface PracticeInput {
  readonly cardId: string;
  readonly result: PracticeResult;
  readonly environment: string | null;
  readonly cost: string | null;
  readonly note?: string | null;
  readonly cardTitle?: string | null;
  readonly conditions?: readonly string[];
  readonly attested: boolean;
}

export interface WorkspaceView {
  readonly loaded: boolean;
  readonly loadError: boolean;
  readonly workspace: DemoWorkspace | null;
  readonly items: readonly ToolItem[];
  readonly adopted: readonly string[];
  readonly practiced: readonly string[];
  readonly feedback: FeedbackSnapshot;
  readonly drafts: Readonly<Record<string, string>>;
  readonly feedbacks: readonly SavedFeedbackRecord[];
  readonly legacyDraft: string | null;
  readonly roundtables: RoundtableSnapshot;
  readonly persistFailed: boolean;
  readonly liveLoading: boolean;
  readonly liveError: string | null;
  readonly liveNotice: string | null;
  /** 每次实时检索成功自增，用于触发界面滚动等一次性反馈。 */
  readonly liveVersion: number;
  readonly searchLive: (query: string) => Promise<void>;
  readonly toggleAdopt: (id: string) => void;
  readonly submitPractice: (input: PracticeInput) => boolean;
  readonly listPractice: (cardId: string) => readonly PracticeFeedback[];
  readonly deletePractice: (feedbackId: string) => boolean;
  readonly setDraft: (cardId: string, value: string) => void;
  readonly clearDraft: (cardId: string) => void;
  readonly saveFeedback: (input: {
    readonly id: string;
    readonly cardId: string;
    readonly cardTitle: string;
    readonly text: string;
  }) => SavedFeedbackRecord;
  readonly deleteFeedback: (id: string) => void;
  readonly confirmTable: (tableId: string) => boolean;
  readonly toggleFavorite: (tableId: string) => boolean;
  readonly enableTableCapabilities: (
    tableId: string,
    capabilities: readonly string[]
  ) => boolean;
  readonly disableTableCapabilities: (tableId: string) => boolean;
  readonly discardLegacyDraft: () => void;
  readonly retryLoad: () => void;
  readonly clearAll: () => void;
}

function readSaved() {
  const storage = browserWorkspaceStorage();
  if (!storage) return DEFAULT_WORKSPACE_STATE;
  const saved = loadWorkspaceState(storage, { legacyCardIds: demoLegacyCardIds() });
  saveWorkspaceState(storage, saved);
  return saved;
}

export function useWorkspaceState(): WorkspaceView {
  const [saved] = useState(readSaved);
  const storeRef = useRef<ReturnType<typeof createFeedbackStore> | null>(null);
  if (storeRef.current === null) {
    storeRef.current = createFeedbackStore({ snapshot: saved.feedback });
  }
  const [workspace, setWorkspace] = useState<DemoWorkspace | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [adopted, setAdopted] = useState<readonly string[]>(saved.adopted);
  const [feedback, setFeedback] = useState<FeedbackSnapshot>(saved.feedback);
  const [drafts, setDrafts] = useState<Readonly<Record<string, string>>>(saved.drafts);
  const [feedbacks, setFeedbacks] = useState<readonly SavedFeedbackRecord[]>(
    saved.feedbacks
  );
  const [legacyDraft, setLegacyDraft] = useState<string | null>(saved.legacyDraft);
  const [roundtables, setRoundtables] = useState<RoundtableSnapshot>(
    saved.roundtables
  );
  const [persistFailed, setPersistFailed] = useState(false);
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [liveNotice, setLiveNotice] = useState<string | null>(null);
  const [liveVersion, setLiveVersion] = useState(0);

  useEffect(() => {
    let active = true;
    void tryLoadWorkspace(createDemoWorkspace).then((result) => {
      if (!active) return;
      if (result.ok) {
        for (const tableId of saved.roundtables.confirmed) {
          result.workspace.store.confirm(tableId);
        }
        for (const tableId of saved.roundtables.favorites) {
          if (saved.roundtables.confirmed.includes(tableId)) {
            result.workspace.store.favorite(tableId);
          }
        }
        for (const [tableId, capabilities] of Object.entries(
          saved.roundtables.grants
        )) {
          if (saved.roundtables.confirmed.includes(tableId)) {
            result.workspace.store.enable(tableId, capabilities);
          }
        }
        setWorkspace(result.workspace);
      } else {
        setWorkspace(null);
        setLoadError(true);
      }
    });
    return () => {
      active = false;
    };
  }, [loadAttempt, saved.roundtables]);

  const searchLive = useCallback(async (query: string) => {
    setLiveLoading(true);
    setLiveError(null);
    setLiveNotice(null);
    try {
      const next = await createLiveWorkspace(query);
      setWorkspace(next);
      setLoadError(false);
      setLiveNotice(liveSearchNotice(buildToolItems(next).length));
      setLiveVersion((current) => current + 1);
    } catch (caught) {
      setLiveError(caught instanceof Error ? caught.message : "知乎实时检索失败");
    } finally {
      setLiveLoading(false);
    }
  }, []);

  const retryLoad = useCallback(() => {
    setLoadError(false);
    setWorkspace(null);
    setLoadAttempt((attempt) => attempt + 1);
  }, []);

  const persist = useCallback((patch: WorkspacePatch) => {
    const storage = browserWorkspaceStorage();
    if (!storage) {
      setPersistFailed(true);
      return;
    }
    setPersistFailed(!updateWorkspaceState(storage, patch));
  }, []);

  const toggleAdopt = useCallback(
    (id: string) => {
      setAdopted((current) => {
        const next = current.includes(id)
          ? current.filter((value) => value !== id)
          : [...current, id];
        persist({ adopted: next });
        return next;
      });
    },
    [persist]
  );

  const submitPractice = useCallback(
    (input: PracticeInput): boolean => {
      const store = storeRef.current;
      if (!store) return false;
      try {
        store.submit({
          userId: "local-default",
          cardId: input.cardId,
          taskStatus: "SUCCEEDED",
          usedCardIds: [input.cardId],
          verification: "USER_ATTESTED",
          attested: input.attested,
          result: input.result,
          environment: input.environment,
          cost: input.cost,
          note: input.note ?? null,
          cardTitle: input.cardTitle ?? null,
          conditions: input.conditions ?? []
        });
      } catch {
        return false;
      }
      const snapshot = store.snapshot();
      setFeedback(snapshot);
      persist({ feedback: snapshot });
      return true;
    },
    [persist]
  );

  const listPractice = useCallback((cardId: string) => {
    return storeRef.current?.listByCard(cardId) ?? [];
  }, []);

  const deletePractice = useCallback(
    (feedbackId: string): boolean => {
      const store = storeRef.current;
      if (!store || !store.remove(feedbackId)) return false;
      const snapshot = store.snapshot();
      setFeedback(snapshot);
      persist({ feedback: snapshot });
      return true;
    },
    [persist]
  );

  const setDraft = useCallback(
    (cardId: string, value: string) => {
      setDrafts((current) => {
        const next = setCardDraft(current, cardId, value);
        persist({ drafts: next });
        return next;
      });
    },
    [persist]
  );

  const clearDraft = useCallback(
    (cardId: string) => {
      setDrafts((current) => {
        const next = removeCardDraft(current, cardId);
        persist({ drafts: next });
        return next;
      });
    },
    [persist]
  );

  const saveFeedback = useCallback(
    (input: {
      readonly id: string;
      readonly cardId: string;
      readonly cardTitle: string;
      readonly text: string;
    }): SavedFeedbackRecord => {
      const record: SavedFeedbackRecord = {
        ...input,
        updatedAt: new Date().toISOString()
      };
      setFeedbacks((current) => {
        const next = upsertFeedbackRecord(current, record);
        persist({ feedbacks: next });
        return next;
      });
      return record;
    },
    [persist]
  );

  const deleteFeedback = useCallback(
    (id: string) => {
      setFeedbacks((current) => {
        const next = removeFeedbackRecord(current, id);
        persist({ feedbacks: next });
        return next;
      });
    },
    [persist]
  );

  const confirmTable = useCallback(
    (tableId: string): boolean => {
      if (!workspace || !workspace.store.confirm(tableId)) return false;
      setRoundtables((current) => {
        const next = {
          ...current,
          confirmed: [...new Set([...current.confirmed, tableId])]
        };
        persist({ roundtables: next });
        return next;
      });
      return true;
    },
    [persist, workspace]
  );

  const toggleFavorite = useCallback(
    (tableId: string): boolean => {
      if (!workspace || !roundtables.confirmed.includes(tableId)) return false;
      const favorite = roundtables.favorites.includes(tableId);
      const ok = favorite
        ? workspace.store.unfavorite(tableId)
        : workspace.store.favorite(tableId);
      if (!ok) return false;
      setRoundtables((current) => {
        const next = {
          ...current,
          favorites: favorite
            ? current.favorites.filter((id) => id !== tableId)
            : [...new Set([...current.favorites, tableId])]
        };
        persist({ roundtables: next });
        return next;
      });
      return true;
    },
    [persist, roundtables, workspace]
  );

  const enableTableCapabilities = useCallback(
    (tableId: string, capabilities: readonly string[]): boolean => {
      if (!workspace || !roundtables.confirmed.includes(tableId)) return false;
      const result = workspace.store.enable(tableId, capabilities);
      if (!result.ok) return false;
      setRoundtables((current) => {
        const next = {
          ...current,
          grants: { ...current.grants, [tableId]: result.granted }
        };
        persist({ roundtables: next });
        return next;
      });
      return true;
    },
    [persist, roundtables.confirmed, workspace]
  );

  const disableTableCapabilities = useCallback(
    (tableId: string): boolean => {
      if (!workspace || !workspace.store.disable(tableId)) return false;
      setRoundtables((current) => {
        const grants = { ...current.grants };
        delete grants[tableId];
        const next = { ...current, grants };
        persist({ roundtables: next });
        return next;
      });
      return true;
    },
    [persist, workspace]
  );

  const discardLegacyDraft = useCallback(() => {
    setLegacyDraft(null);
    persist({ legacyDraft: null });
  }, [persist]);

  const clearAll = useCallback(() => {
    try {
      window.localStorage.removeItem(WORKSPACE_STORAGE_KEY);
    } catch {
      // 存储不可用时无可清空。
    }
    window.location.reload();
  }, []);

  const items = useMemo(
    () => (workspace ? buildToolItems(workspace) : []),
    [workspace]
  );
  const practiced = useMemo(
    () => feedback.records.map((record) => record.cardId),
    [feedback]
  );

  return {
    loaded: workspace !== null,
    loadError,
    workspace,
    items,
    adopted,
    practiced,
    feedback,
    drafts,
    feedbacks,
    legacyDraft,
    roundtables,
    persistFailed,
    liveLoading,
    liveError,
    liveNotice,
    liveVersion,
    searchLive,
    toggleAdopt,
    submitPractice,
    listPractice,
    deletePractice,
    setDraft,
    clearDraft,
    saveFeedback,
    deleteFeedback,
    confirmTable,
    toggleFavorite,
    enableTableCapabilities,
    disableTableCapabilities,
    discardLegacyDraft,
    retryLoad,
    clearAll
  };
}
