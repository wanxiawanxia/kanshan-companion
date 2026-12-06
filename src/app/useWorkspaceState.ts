import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  createFeedbackStore,
  type FeedbackSnapshot,
  type PracticeFeedback,
  type PracticeResult
} from "../experience/feedback";
import { setCardDraft } from "./drafts";
import { buildToolItems, type ToolItem } from "./toolState";
import {
  createDemoWorkspace,
  createLiveWorkspace,
  demoLegacyCardIds,
  tryLoadWorkspace,
  type DemoWorkspace
} from "./workspace";
import {
  DEFAULT_WORKSPACE_STATE,
  WORKSPACE_STORAGE_KEY,
  browserWorkspaceStorage,
  loadWorkspaceState,
  saveWorkspaceState,
  updateWorkspaceState,
  type WorkspacePatch
} from "./workspaceStorage";

export interface PracticeInput {
  readonly cardId: string;
  readonly result: PracticeResult;
  readonly environment: string | null;
  readonly cost: string | null;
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
  readonly legacyDraft: string | null;
  readonly persistFailed: boolean;
  readonly liveLoading: boolean;
  readonly liveError: string | null;
  readonly searchLive: (query: string) => Promise<void>;
  readonly toggleAdopt: (id: string) => void;
  readonly submitPractice: (input: PracticeInput) => boolean;
  readonly listPractice: (cardId: string) => readonly PracticeFeedback[];
  readonly setDraft: (cardId: string, value: string) => void;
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
  const [legacyDraft, setLegacyDraft] = useState<string | null>(saved.legacyDraft);
  const [persistFailed, setPersistFailed] = useState(false);
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void tryLoadWorkspace(createDemoWorkspace).then((result) => {
      if (!active) return;
      if (result.ok) {
        setWorkspace(result.workspace);
      } else {
        setWorkspace(null);
        setLoadError(true);
      }
    });
    return () => {
      active = false;
    };
  }, [loadAttempt]);

  const searchLive = useCallback(async (query: string) => {
    setLiveLoading(true);
    setLiveError(null);
    try {
      const next = await createLiveWorkspace(query);
      setWorkspace(next);
      setLoadError(false);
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
          cost: input.cost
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
    legacyDraft,
    persistFailed,
    liveLoading,
    liveError,
    searchLive,
    toggleAdopt,
    submitPractice,
    listPractice,
    setDraft,
    discardLegacyDraft,
    retryLoad,
    clearAll
  };
}
