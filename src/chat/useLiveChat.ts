import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { MAX_CONNECT_ATTEMPTS, retryDelayMs } from "../core/retry";
import { systemCompanionClock, type CompanionState } from "../companion/phases";
import {
  DEFAULT_SETTINGS,
  type CompanionPresentation,
  type CompanionSettings
} from "../companion/presentation";
import {
  describeChat,
  initialChatCompanion,
  reduceChatCompanion,
  type ChatCompanionFact
} from "./chatPhase";
import {
  applyMessageEvent,
  applySnapshot,
  applyStatusEvent,
  beginSend,
  canSend,
  draftAfterError,
  failSend,
  initialLiveChatState,
  isBusy,
  lastAssistant,
  lastUser,
  type LiveChatState
} from "./live";
import {
  ChatApiError,
  cancelChat,
  createChatSession,
  deleteChatSession,
  getChatSnapshot,
  listChatSessions,
  sendMessage,
  switchChatSession,
  type ChatSessionRecord
} from "./modelApi";
import {
  parseChatMessageEvent,
  parseChatStatusEvent,
  type ChatMessage,
  type ChatRunStatus,
  type ModelConfigView
} from "./protocol";

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function codeOf(error: unknown): string {
  return error instanceof ChatApiError ? error.code : "UNKNOWN";
}

export interface LiveChatView {
  readonly messages: readonly ChatMessage[];
  readonly model: ModelConfigView | null;
  readonly runStatus: ChatRunStatus;
  readonly connected: boolean;
  readonly errorCode: string | null;
  readonly phase: CompanionState;
  readonly presentation: CompanionPresentation;
  readonly reducedMotion: boolean;
  readonly draft: string;
  readonly canSend: boolean;
  readonly busy: boolean;
  readonly setDraft: (value: string) => void;
  readonly send: (context?: string) => Promise<void>;
  readonly cancel: () => Promise<void>;
  readonly retry: () => void;
  readonly refresh: () => Promise<void>;
  readonly sessionId: string;
  readonly sessions: readonly ChatSessionRecord[];
  readonly refreshSessions: () => Promise<void>;
  readonly createSession: () => Promise<void>;
  readonly switchSession: (sessionId: string) => Promise<void>;
  readonly deleteSession: (sessionId: string) => Promise<void>;
}

export function useLiveChat(): LiveChatView {
  const [state, setState] = useState<LiveChatState>(initialLiveChatState);
  const [sessionId, setSessionId] = useState("main");
  const [sessions, setSessions] = useState<readonly ChatSessionRecord[]>([]);
  const [phase, setPhase] = useState<CompanionState>(() =>
    initialChatCompanion(new Date().toISOString())
  );
  const [draft, setDraft] = useState("");
  const [reducedMotion, setReducedMotion] = useState(prefersReducedMotion);
  const clock = useMemo(() => systemCompanionClock(), []);
  const statusRef = useRef<ChatRunStatus>("idle");
  const lastStatusRef = useRef<ChatRunStatus>("idle");
  const pendingTextRef = useRef<string | null>(null);

  const loadSession = useCallback(async (target: string) => {
    try {
      const snapshot = await getChatSnapshot(target);
      setState((previous) => applySnapshot(previous, snapshot));
    } catch (error) {
      setState((previous) => ({
        ...previous,
        connected: false,
        errorCode: codeOf(error)
      }));
    }
  }, []);

  const refresh = useCallback(async () => {
    await loadSession(sessionId);
  }, [loadSession, sessionId]);

  const refreshSessions = useCallback(async () => {
    try {
      setSessions(await listChatSessions());
    } catch {
      // 会话列表暂不可用时保留当前会话。
    }
  }, []);

  const createSession = useCallback(async () => {
    const next = `session-${Date.now()}`;
    await createChatSession(next);
    setSessionId(next);
    await loadSession(next);
    setSessions(await listChatSessions());
  }, [loadSession]);

  const switchSession = useCallback(
    async (next: string) => {
      await switchChatSession(next);
      setSessionId(next);
      await loadSession(next);
      await refreshSessions();
    },
    [loadSession, refreshSessions]
  );

  const deleteSession = useCallback(
    async (target: string) => {
      await deleteChatSession(target);
      if (target === sessionId) {
        setSessionId("main");
        await loadSession("main");
      }
      await refreshSessions();
    },
    [loadSession, refreshSessions, sessionId]
  );

  useEffect(() => {
    let active = true;
    const unlisteners: Array<() => void> = [];
    let attempt = 0;
    let timer: number | undefined;

    const stopAll = () => {
      for (const stop of unlisteners.splice(0)) {
        stop();
      }
    };

    const setup = async () => {
      try {
        const stopMessages = await listen<unknown>("chat-message-v1", (event) => {
          const parsed = parseChatMessageEvent(event.payload);
          if (parsed) {
            setState((previous) => applyMessageEvent(previous, parsed));
          }
        });
        const stopStatus = await listen<unknown>("chat-status-v1", (event) => {
          const parsed = parseChatStatusEvent(event.payload);
          if (!parsed) {
            return;
          }
          setState((previous) => applyStatusEvent(previous, parsed));
          const pending = pendingTextRef.current;
          if (parsed.status === "error" && pending !== null) {
            setDraft((current) => draftAfterError(current, pending));
          }
          if (parsed.status !== "streaming" && parsed.status !== "thinking") {
            pendingTextRef.current = null;
          }
        });
        if (!active) {
          stopMessages();
          stopStatus();
          return;
        }
        unlisteners.push(stopMessages, stopStatus);
        await refresh();
        await refreshSessions();
      } catch {
        if (!active) {
          return;
        }
        stopAll();
        setState((previous) => ({ ...previous, connected: false }));
        if (attempt < MAX_CONNECT_ATTEMPTS) {
          const delay = retryDelayMs(attempt);
          attempt += 1;
          timer = window.setTimeout(() => {
            void setup();
          }, delay);
        }
      }
    };

    void setup();
    return () => {
      active = false;
      if (timer !== undefined) {
        window.clearTimeout(timer);
      }
      stopAll();
    };
  }, [refresh, refreshSessions]);

  useEffect(() => {
    const onFocus = () => {
      void refresh();
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refresh]);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    statusRef.current = state.runStatus;
  }, [state.runStatus]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const status = statusRef.current;
      const changed = status !== lastStatusRef.current;
      if (changed) lastStatusRef.current = status;
      setPhase((previous) => {
        let next = reduceChatCompanion(previous, { kind: "tick" }, clock);
        if (changed) {
          const fact: ChatCompanionFact | null =
            status === "thinking"
              ? { kind: "submit" }
              : status === "streaming"
                ? { kind: "firstDelta" }
                : status === "done"
                  ? { kind: "done" }
                  : status === "error"
                    ? { kind: "error" }
                    : status === "cancelled"
                      ? { kind: "cancel" }
                      : null;
          if (fact) {
            next = reduceChatCompanion(next, fact, clock);
          }
        }
        return next;
      });
    }, 250);
    return () => window.clearInterval(timer);
  }, [clock]);

  const settings: CompanionSettings = useMemo(
    () => ({ ...DEFAULT_SETTINGS, reducedMotion }),
    [reducedMotion]
  );
  const presentation = useMemo(
    () => describeChat(phase, settings),
    [phase, settings]
  );

  const send = useCallback(
    async (context?: string) => {
      const text = draft.trim();
      if (!text || !canSend(state)) return;
      const clientMessageId = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      const next = beginSend(state, text, clientMessageId, createdAt);
      pendingTextRef.current = text;
      setState(next.state);
      setDraft("");
      statusRef.current = "thinking";
      lastStatusRef.current = "thinking";
      setPhase((previous) =>
        reduceChatCompanion(previous, { kind: "submit" }, clock)
      );
      try {
        await sendMessage({
          sessionId,
          clientMessageId,
          text,
          ...(context ? { context } : {})
        });
      } catch (error) {
        const code = codeOf(error);
        pendingTextRef.current = null;
        setState((previous) => failSend(previous, clientMessageId, code));
        setDraft(text);
        setPhase((previous) =>
          reduceChatCompanion(previous, { kind: "error" }, clock)
        );
      }
    },
    [draft, state, clock, sessionId]
  );

  const cancel = useCallback(async () => {
    const assistant = lastAssistant(state.messages);
    if (!assistant || assistant.status !== "streaming") return;
    statusRef.current = "cancelled";
    lastStatusRef.current = "cancelled";
    setPhase((previous) =>
      reduceChatCompanion(previous, { kind: "cancel" }, clock)
    );
    try {
      await cancelChat({
        sessionId,
        messageId: assistant.messageId
      });
    } catch (error) {
      const code = codeOf(error);
      setState((previous) => ({
        ...previous,
        runStatus: "error",
        errorCode: code
      }));
      setPhase((previous) =>
        reduceChatCompanion(previous, { kind: "error" }, clock)
      );
    }
  }, [state.messages, clock, sessionId]);

  const retry = useCallback(() => {
    const last = lastUser(state.messages);
    if (last) setDraft(last.text);
  }, [state.messages]);

  return {
    messages: state.messages,
    model: state.model,
    runStatus: state.runStatus,
    connected: state.connected,
    errorCode: state.errorCode,
    phase,
    presentation,
    reducedMotion,
    draft,
    canSend: canSend(state),
    busy: isBusy(state.runStatus),
    setDraft,
    send,
    cancel,
    retry,
    refresh,
    sessionId,
    sessions,
    refreshSessions,
    createSession,
    switchSession,
    deleteSession
  };
}
