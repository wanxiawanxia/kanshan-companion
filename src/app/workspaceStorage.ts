import {
  parseFeedbackSnapshot,
  type FeedbackSnapshot,
  type PracticeFeedback
} from "../experience/feedback";
import {
  parseMemorySnapshot,
  type MemoryItem,
  type MemorySnapshot
} from "../memory";
import { parseOnboardingSnapshot, type OnboardingSnapshot } from "../onboarding";

export const WORKSPACE_STORAGE_KEY = "kanshan.workspace.v1";

export interface WorkspaceStorageLike {
  readonly getItem: (key: string) => string | null;
  readonly setItem: (key: string, value: string) => void;
}

const EMPTY_MEMORY: MemorySnapshot = { items: [], dismissedFingerprints: [] };
const EMPTY_ONBOARDING: OnboardingSnapshot = {
  step: "greet",
  skipped: false,
  hints: [],
  startedAt: null
};
const EMPTY_ROUNDTABLES: RoundtableSnapshot = {
  confirmed: [],
  favorites: [],
  grants: {}
};

export interface RoundtableSnapshot {
  readonly confirmed: readonly string[];
  readonly favorites: readonly string[];
  readonly grants: Readonly<Record<string, readonly string[]>>;
}

/** 本机保存的反馈文本记录：按「经验 + 实践记录」生成，可查询与删除。 */
export interface SavedFeedbackRecord {
  readonly id: string;
  readonly cardId: string;
  readonly cardTitle: string;
  readonly text: string;
  readonly updatedAt: string;
}

export interface StoredWorkspaceState {
  readonly version: 6;
  readonly adopted: readonly string[];
  readonly feedback: FeedbackSnapshot;
  readonly drafts: Readonly<Record<string, string>>;
  readonly feedbacks: readonly SavedFeedbackRecord[];
  readonly legacyDraft: string | null;
  readonly memory: MemorySnapshot;
  readonly onboarding: OnboardingSnapshot;
  readonly roundtables: RoundtableSnapshot;
}

export type WorkspacePatch = Partial<
  Pick<
    StoredWorkspaceState,
    | "adopted"
    | "feedback"
    | "drafts"
    | "feedbacks"
    | "legacyDraft"
    | "memory"
    | "onboarding"
    | "roundtables"
  >
>;

export const DEFAULT_WORKSPACE_STATE: StoredWorkspaceState = {
  version: 6,
  adopted: [],
  feedback: { version: 2, records: [] },
  drafts: {},
  feedbacks: [],
  legacyDraft: null,
  memory: EMPTY_MEMORY,
  onboarding: EMPTY_ONBOARDING,
  roundtables: EMPTY_ROUNDTABLES
};

/** 同一 id（经验+实践）覆盖写入，新的排在前面。 */
export function upsertFeedbackRecord(
  records: readonly SavedFeedbackRecord[],
  record: SavedFeedbackRecord
): SavedFeedbackRecord[] {
  return [record, ...records.filter((item) => item.id !== record.id)];
}

export function removeFeedbackRecord(
  records: readonly SavedFeedbackRecord[],
  id: string
): SavedFeedbackRecord[] {
  return records.filter((record) => record.id !== id);
}

export function filterFeedbackRecords(
  records: readonly SavedFeedbackRecord[],
  query: string
): SavedFeedbackRecord[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...records];
  return records.filter((record) =>
    `${record.cardTitle} ${record.text}`.toLowerCase().includes(needle)
  );
}

export interface LoadWorkspaceOptions {
  /** 当前快照的来源标识，用于迁移旧版 demo-card-N 位置标识。 */
  readonly legacyCardIds?: readonly string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseDrafts(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {};
  const drafts: Record<string, string> = {};
  for (const [cardId, draft] of Object.entries(value)) {
    if (cardId.length > 0 && typeof draft === "string") {
      drafts[cardId] = draft;
    }
  }
  return drafts;
}

function parseFeedbacks(value: unknown): SavedFeedbackRecord[] {
  if (!Array.isArray(value)) return [];
  const records: SavedFeedbackRecord[] = [];
  for (const item of value) {
    if (!isRecord(item)) continue;
    const { id, cardId, cardTitle, text, updatedAt } = item;
    if (typeof id !== "string" || id.length === 0) continue;
    if (typeof cardId !== "string" || cardId.length === 0) continue;
    if (typeof cardTitle !== "string" || typeof text !== "string") continue;
    if (text.length === 0) continue;
    if (typeof updatedAt !== "string" || updatedAt.length === 0) continue;
    records.push({ id, cardId, cardTitle, text, updatedAt });
  }
  return records;
}

function migrateFactKey(factKey: string, ids: ReadonlyMap<string, string>): string {
  for (const [oldId, newId] of ids) {
    if (factKey === `practice.${oldId}`) return `practice.${newId}`;
  }
  return factKey;
}

function migrateSourceTaskId(taskId: string, ids: ReadonlyMap<string, string>): string {
  for (const [oldId, newId] of ids) {
    if (taskId === `practice:${oldId}`) return `practice:${newId}`;
  }
  return taskId;
}

function migrateMemoryItem(item: MemoryItem, ids: ReadonlyMap<string, string>): MemoryItem {
  return {
    ...item,
    factKey: migrateFactKey(item.factKey, ids),
    sourceTaskId: migrateSourceTaskId(item.sourceTaskId, ids),
    history: item.history.map((previous) => migrateMemoryItem(previous, ids))
  };
}

function migrateMemory(memory: MemorySnapshot, ids: ReadonlyMap<string, string>): MemorySnapshot {
  return {
    items: memory.items.map((item) => migrateMemoryItem(item, ids)),
    dismissedFingerprints: memory.dismissedFingerprints.map((fingerprint) => {
      const separator = fingerprint.lastIndexOf("|");
      if (separator < 0) return fingerprint;
      const scope = fingerprint.slice(0, separator + 1);
      const factKey = fingerprint.slice(separator + 1);
      return `${scope}${migrateFactKey(factKey, ids)}`;
    })
  };
}

function migrateCardIds(
  state: StoredWorkspaceState,
  options: LoadWorkspaceOptions
): StoredWorkspaceState {
  const ids = new Map<string, string>();
  options.legacyCardIds?.forEach((sourceId, index) => {
    const trimmed = sourceId.trim();
    if (trimmed.length > 0) ids.set(`demo-card-${index + 1}`, trimmed);
  });
  if (ids.size === 0) return state;

  const migrateId = (cardId: string) => ids.get(cardId) ?? cardId;
  const adopted = [...new Set(state.adopted.map(migrateId))];
  const records: PracticeFeedback[] = state.feedback.records.map((record) => ({
    ...record,
    cardId: migrateId(record.cardId)
  }));
  const drafts: Record<string, string> = {};
  for (const [cardId, draft] of Object.entries(state.drafts)) {
    drafts[migrateId(cardId)] = draft;
  }
  const feedbacks = state.feedbacks.map((record) => ({
    ...record,
    cardId: migrateId(record.cardId)
  }));
  return {
    ...state,
    adopted,
    feedback: { ...state.feedback, records },
    drafts,
    feedbacks,
    memory: migrateMemory(state.memory, ids)
  };
}

function parseStringArray(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    return null;
  }
  return [...new Set(value)];
}

function parseGrants(value: unknown): Record<string, readonly string[]> {
  if (!isRecord(value)) return {};
  const grants: Record<string, readonly string[]> = {};
  for (const [tableId, capabilities] of Object.entries(value)) {
    const parsed = parseStringArray(capabilities);
    if (parsed && parsed.length > 0) grants[tableId] = parsed;
  }
  return grants;
}

function parseRoundtableSnapshot(value: unknown): RoundtableSnapshot {
  if (!isRecord(value)) return EMPTY_ROUNDTABLES;
  const confirmed = parseStringArray(value.confirmed) ?? [];
  const favorites = parseStringArray(value.favorites) ?? [];
  return { confirmed, favorites, grants: parseGrants(value.grants) };
}

function parseState(
  value: unknown,
  options: LoadWorkspaceOptions
): StoredWorkspaceState | null {
  if (
    !isRecord(value) ||
    (value.version !== 1 &&
      value.version !== 2 &&
      value.version !== 3 &&
      value.version !== 4 &&
      value.version !== 5 &&
      value.version !== 6)
  ) {
    return null;
  }
  const adopted = value.version === 1 ? [] : value.adopted;
  if (!Array.isArray(adopted) || adopted.some((id) => typeof id !== "string")) {
    return null;
  }
  const feedback = parseFeedbackSnapshot(value.feedback);
  if (!feedback) {
    return null;
  }

  const drafts =
    value.version === 4 || value.version === 5 || value.version === 6
      ? parseDrafts(value.drafts)
      : {};
  const rawLegacyDraft =
    value.version === 4 || value.version === 5 || value.version === 6
      ? value.legacyDraft
      : value.draft;
  const legacyDraft =
    rawLegacyDraft === null || rawLegacyDraft === undefined
      ? null
      : typeof rawLegacyDraft === "string"
        ? rawLegacyDraft
        : null;
  if (
    (value.version === 4 || value.version === 5 || value.version === 6) &&
    value.legacyDraft !== null &&
    typeof value.legacyDraft !== "string"
  ) {
    return null;
  }

  const state: StoredWorkspaceState = {
    version: 6,
    adopted: adopted as string[],
    feedback,
    drafts,
    feedbacks: value.version === 6 ? parseFeedbacks(value.feedbacks) : [],
    legacyDraft,
    memory: parseMemorySnapshot(value.memory) ?? EMPTY_MEMORY,
    onboarding: parseOnboardingSnapshot(value.onboarding) ?? EMPTY_ONBOARDING,
    roundtables: parseRoundtableSnapshot(value.roundtables)
  };
  return migrateCardIds(state, options);
}

export function loadWorkspaceState(
  storage: WorkspaceStorageLike,
  options: LoadWorkspaceOptions = {}
): StoredWorkspaceState {
  try {
    const raw = storage.getItem(WORKSPACE_STORAGE_KEY);
    if (!raw) {
      return DEFAULT_WORKSPACE_STATE;
    }
    return parseState(JSON.parse(raw) as unknown, options) ?? DEFAULT_WORKSPACE_STATE;
  } catch {
    return DEFAULT_WORKSPACE_STATE;
  }
}

export function saveWorkspaceState(
  storage: WorkspaceStorageLike,
  state: StoredWorkspaceState
): boolean {
  try {
    storage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function updateWorkspaceState(
  storage: WorkspaceStorageLike,
  patch: WorkspacePatch
): boolean {
  const current = loadWorkspaceState(storage);
  return saveWorkspaceState(storage, { ...current, ...patch });
}

export function browserWorkspaceStorage(): WorkspaceStorageLike | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
