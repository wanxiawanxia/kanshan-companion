import type { TaskStatus } from "../task/status";

export type PracticeResult = "useful" | "partial" | "not_useful";
export type PracticeVerification = "USER_ATTESTED" | "TASK_VERIFIED";

export interface PracticeSubmission {
  readonly userId: string;
  readonly cardId: string;
  readonly taskStatus: TaskStatus;
  readonly usedCardIds: readonly string[];
  readonly verification: PracticeVerification;
  readonly attested?: boolean;
  readonly result: PracticeResult;
  readonly environment: string | null;
  readonly cost: string | null;
  readonly note?: string | null;
  readonly cardTitle?: string | null;
  readonly conditions?: readonly string[];
}

export interface PracticeFeedback {
  readonly feedbackId: string;
  readonly userId: string;
  readonly cardId: string;
  readonly result: PracticeResult;
  readonly environment: string | null;
  readonly cost: string | null;
  readonly note: string | null;
  readonly cardTitle: string | null;
  readonly conditions: readonly string[];
  readonly submittedAt: string;
  readonly verification: PracticeVerification;
}

export interface FeedbackGroup {
  readonly environment: string;
  readonly total: number;
  readonly useful: number;
  readonly partial: number;
  readonly notUseful: number;
}

export interface FeedbackSummary {
  readonly total: number;
  readonly percentage?: number;
  readonly byEnvironment: readonly FeedbackGroup[];
  readonly failureFocus: string | null;
}

export interface FeedbackCard {
  readonly cardId: string;
  readonly claim: string;
  readonly conditions: readonly string[];
  readonly authorDisplay: string;
  readonly sourceUrl: string;
}

export interface FeedbackClock {
  readonly now: () => string;
  readonly newId: () => string;
}

export type FeedbackErrorCode = "NOT_PRACTICED" | "INVALID_RESULT";

export class FeedbackError extends Error {
  readonly code: FeedbackErrorCode;

  constructor(code: FeedbackErrorCode, message: string) {
    super(message);
    this.name = "FeedbackError";
    this.code = code;
  }
}

export interface FeedbackSnapshot {
  readonly version: 2;
  readonly records: readonly PracticeFeedback[];
}

export interface FeedbackStoreOptions {
  readonly clock?: FeedbackClock;
  readonly snapshot?: FeedbackSnapshot;
}

export interface FeedbackStore {
  submit(input: PracticeSubmission): PracticeFeedback;
  remove(feedbackId: string): boolean;
  listByCard(cardId: string): readonly PracticeFeedback[];
  summary(cardId: string): FeedbackSummary;
  snapshot(): FeedbackSnapshot;
}

const RESULTS: readonly PracticeResult[] = ["useful", "partial", "not_useful"];
const UNSPECIFIED = "未注明版本";

function defaultClock(): FeedbackClock {
  return {
    now: () => new Date().toISOString(),
    newId: () => crypto.randomUUID()
  };
}

function groupByEnvironment(records: readonly PracticeFeedback[]): FeedbackGroup[] {
  const groups = new Map<string, FeedbackGroup & { useful: number; partial: number; notUseful: number }>();
  for (const record of records) {
    const environment = record.environment?.trim() || UNSPECIFIED;
    const current = groups.get(environment) ?? {
      environment,
      total: 0,
      useful: 0,
      partial: 0,
      notUseful: 0
    };
    groups.set(environment, {
      ...current,
      total: current.total + 1,
      useful: current.useful + (record.result === "useful" ? 1 : 0),
      partial: current.partial + (record.result === "partial" ? 1 : 0),
      notUseful: current.notUseful + (record.result === "not_useful" ? 1 : 0)
    });
  }
  return [...groups.values()];
}

function failureFocus(groups: readonly FeedbackGroup[]): string | null {
  const max = Math.max(0, ...groups.map((group) => group.notUseful));
  if (max === 0) {
    return null;
  }
  const leaders = groups.filter((group) => group.notUseful === max);
  return leaders.length === 1 ? leaders[0]?.environment ?? null : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isFeedbackRecord(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value)) return false;
  return (
    typeof value.feedbackId === "string" &&
    typeof value.userId === "string" &&
    typeof value.cardId === "string" &&
    RESULTS.includes(value.result as PracticeResult) &&
    (value.environment === null || typeof value.environment === "string") &&
    (value.cost === null || typeof value.cost === "string") &&
    (value.note === undefined || value.note === null || typeof value.note === "string") &&
    (value.cardTitle === undefined || value.cardTitle === null || typeof value.cardTitle === "string") &&
    (value.conditions === undefined ||
      (Array.isArray(value.conditions) &&
        value.conditions.every((item) => typeof item === "string"))) &&
    typeof value.submittedAt === "string"
  );
}

export function parseFeedbackSnapshot(input: unknown): FeedbackSnapshot | null {
  if (
    !isRecord(input) ||
    (input.version !== 1 && input.version !== 2) ||
    !Array.isArray(input.records)
  ) {
    return null;
  }
  if (!input.records.every(isFeedbackRecord)) {
    return null;
  }
  if (
    input.version === 2 &&
    input.records.some(
      (record) =>
        record.verification !== "USER_ATTESTED" &&
        record.verification !== "TASK_VERIFIED"
    )
  ) {
    return null;
  }
  const records: PracticeFeedback[] = input.records.map((record) => ({
    feedbackId: record.feedbackId as string,
    userId: record.userId as string,
    cardId: record.cardId as string,
    result: record.result as PracticeResult,
    environment: record.environment as string | null,
    cost: record.cost as string | null,
    note: typeof record.note === "string" ? record.note : null,
    cardTitle: typeof record.cardTitle === "string" ? record.cardTitle : null,
    conditions: Array.isArray(record.conditions)
      ? (record.conditions as string[])
      : [],
    submittedAt: record.submittedAt as string,
    verification:
      record.verification === "TASK_VERIFIED" ? "TASK_VERIFIED" : "USER_ATTESTED"
  }));
  return { version: 2, records: structuredClone(records) };
}

function uniqueRecords(records: readonly PracticeFeedback[]): PracticeFeedback[] {
  const byId = new Map<string, PracticeFeedback>();
  for (const record of records) {
    byId.set(record.feedbackId, structuredClone(record));
  }
  return [...byId.values()];
}

function newestFirst(records: readonly PracticeFeedback[]): PracticeFeedback[] {
  return records
    .map((record, index) => ({ record, index }))
    .sort((left, right) => {
      const leftTime = Date.parse(left.record.submittedAt);
      const rightTime = Date.parse(right.record.submittedAt);
      if (Number.isNaN(leftTime) || Number.isNaN(rightTime)) {
        return right.index - left.index;
      }
      return rightTime - leftTime || right.index - left.index;
    })
    .map((entry) => entry.record);
}

export function createFeedbackStore(options: FeedbackStoreOptions = {}): FeedbackStore {
  const clock = options.clock ?? defaultClock();
  const records: PracticeFeedback[] = uniqueRecords(options.snapshot?.records ?? []);

  return {
    submit(input) {
      const usedCard = input.usedCardIds.includes(input.cardId);
      const practiced =
        input.verification === "TASK_VERIFIED"
          ? input.taskStatus === "SUCCEEDED"
          : input.verification === "USER_ATTESTED" && input.attested === true;
      if (!usedCard || !practiced) {
        throw new FeedbackError("NOT_PRACTICED", "只有实际使用过该经验卡才能提交实践");
      }
      if (!RESULTS.includes(input.result)) {
        throw new FeedbackError("INVALID_RESULT", "实践结果无效");
      }
      const feedback: PracticeFeedback = {
        feedbackId: clock.newId(),
        userId: input.userId,
        cardId: input.cardId,
        result: input.result,
        environment: input.environment?.trim() || null,
        cost: input.cost?.trim() || null,
        note: input.note?.trim() || null,
        cardTitle: input.cardTitle?.trim() || null,
        conditions: [...(input.conditions ?? [])],
        submittedAt: clock.now(),
        verification: input.verification
      };
      records.push(feedback);
      return structuredClone(feedback);
    },

    remove(feedbackId) {
      const index = records.findIndex((record) => record.feedbackId === feedbackId);
      if (index < 0) return false;
      records.splice(index, 1);
      return true;
    },

    listByCard(cardId) {
      return structuredClone(
        newestFirst(records.filter((record) => record.cardId === cardId))
      );
    },

    summary(cardId) {
      const recordsForCard = records.filter((record) => record.cardId === cardId);
      const groups = groupByEnvironment(recordsForCard);
      const base = {
        total: recordsForCard.length,
        byEnvironment: structuredClone(groups),
        failureFocus: failureFocus(groups)
      };
      if (recordsForCard.length < 5) {
        return base;
      }
      const useful = recordsForCard.filter((record) => record.result === "useful").length;
      return { ...base, percentage: Math.round((useful / recordsForCard.length) * 100) };
    },

    snapshot() {
      return { version: 2, records: structuredClone(records) };
    }
  };
}

const RESULT_LABELS: Record<PracticeResult, string> = {
  useful: "有用",
  partial: "部分有效",
  not_useful: "没有解决问题"
};

export function renderFeedbackText(
  feedback: PracticeFeedback,
  card: FeedbackCard
): string {
  const conditions = card.conditions.length > 0 ? card.conditions.join("；") : "条件未说明";
  const lines = [
    `做法：${card.claim}`,
    `结果：${RESULT_LABELS[feedback.result]}`,
    `条件：${conditions}`,
    `环境：${feedback.environment ?? "未注明版本"}`,
    `成本：${feedback.cost ?? "未注明"}`,
    ...(feedback.note ? [`具体记录：${feedback.note}`] : []),
    `作者：${card.authorDisplay}`,
    `原文：${card.sourceUrl}`,
    "",
    "看山整理，请核对后发布"
  ];
  return lines.join("\n");
}
