import { useCallback, useState } from "react";

import { MAIN_SESSION } from "../chat/protocol";
import {
  createMemoryStore,
  MemoryError,
  type MemoryCandidate,
  type MemoryFactInput,
  type MemoryItem,
  type MemoryRecallHit
} from "../memory";
import { demoLegacyCardIds } from "./workspace";
import {
  DEFAULT_WORKSPACE_STATE,
  browserWorkspaceStorage,
  loadWorkspaceState,
  updateWorkspaceState
} from "./workspaceStorage";

const MESSAGES: Record<string, string> = {
  INVALID_FACT: "这条记忆的格式无效，没有保存",
  INVALID_SCOPE: "这条记忆的作用范围无效，没有保存",
  SENSITIVE_MEMORY: "内容含密钥或密码特征，没有保存",
  CANDIDATE_NOT_FOUND: "这条记忆已经处理过了"
};

function readSaved() {
  const storage = browserWorkspaceStorage();
  return storage
    ? loadWorkspaceState(storage, { legacyCardIds: demoLegacyCardIds() })
    : DEFAULT_WORKSPACE_STATE;
}

export interface MemoryView {
  readonly pending: readonly MemoryCandidate[];
  readonly items: readonly MemoryItem[];
  readonly notice: string | null;
  readonly persistFailed: boolean;
  readonly propose: (fact: MemoryFactInput | null) => boolean;
  readonly confirm: (candidateId: string) => boolean;
  readonly reject: (candidateId: string) => boolean;
  readonly edit: (memoryId: string, text: string) => boolean;
  readonly remove: (memoryId: string) => void;
  readonly clearAll: () => void;
  readonly recall: (query: string) => readonly MemoryRecallHit[];
  readonly ignore: (memoryId: string) => void;
}

export function useMemory(): MemoryView {
  const [saved] = useState(readSaved);
  const [store] = useState(() => createMemoryStore({ snapshot: saved.memory }));
  const [pending, setPending] = useState<readonly MemoryCandidate[]>([]);
  const [items, setItems] = useState<readonly MemoryItem[]>(() => store.list());
  const [notice, setNotice] = useState<string | null>(null);
  const [persistFailed, setPersistFailed] = useState(false);

  const sync = useCallback(() => {
    setPending(store.pending());
    setItems(store.list());
    const storage = browserWorkspaceStorage();
    if (!storage) {
      setPersistFailed(true);
      return;
    }
    setPersistFailed(!updateWorkspaceState(storage, { memory: store.snapshot() }));
  }, [store]);

  const fail = useCallback((error: unknown) => {
    const message =
      error instanceof MemoryError ? MESSAGES[error.code] : undefined;
    setNotice(message ?? "记忆操作失败");
    return false;
  }, []);

  const propose = useCallback(
    (fact: MemoryFactInput | null) => {
      if (!fact) {
        setNotice("内容含敏感信息或过长，没有生成记忆候选");
        return false;
      }
      try {
        const candidate = store.propose(fact);
        sync();
        setNotice(candidate ? null : "这条事实之前已拒绝，不再询问");
        return candidate !== null;
      } catch (error) {
        return fail(error);
      }
    },
    [store, sync, fail]
  );

  const confirm = useCallback(
    (candidateId: string) => {
      try {
        store.confirm(candidateId);
        sync();
        setNotice("已加入长期记忆");
        return true;
      } catch (error) {
        return fail(error);
      }
    },
    [store, sync, fail]
  );

  const reject = useCallback(
    (candidateId: string) => {
      try {
        store.reject(candidateId);
        sync();
        setNotice("已拒绝，同一事实不再询问");
        return true;
      } catch (error) {
        return fail(error);
      }
    },
    [store, sync, fail]
  );

  const edit = useCallback(
    (memoryId: string, text: string) => {
      try {
        store.edit(memoryId, text);
        sync();
        setNotice("已保存修改");
        return true;
      } catch (error) {
        return fail(error);
      }
    },
    [store, sync, fail]
  );

  const remove = useCallback(
    (memoryId: string) => {
      store.remove(memoryId);
      sync();
      setNotice("已删除");
    },
    [store, sync]
  );

  const clearAll = useCallback(() => {
    store.clearAll();
    sync();
    setNotice("已清空记忆");
  }, [store, sync]);

  const recall = useCallback(
    (query: string) => store.recall({ query, sessionId: MAIN_SESSION, limit: 5 }),
    [store]
  );

  const ignore = useCallback(
    (memoryId: string) => {
      store.ignoreForSession(memoryId, MAIN_SESSION);
    },
    [store]
  );

  return {
    pending,
    items,
    notice,
    persistFailed,
    propose,
    confirm,
    reject,
    edit,
    remove,
    clearAll,
    recall,
    ignore
  };
}
