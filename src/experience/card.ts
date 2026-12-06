/**
 * 经验卡展示模型（001/design.md T6）。
 * 五段与三区分离；概述必须可回溯到定位摘录，否则降级「相关但未确认支持」；
 * 时效提示按 FR-30（跨大版本/废弃接口/功能内置 → 具体年月与版本；不足 → 时间未知）。
 */

import {
  normalizeTitle,
  toExperienceCard,
  type ExperienceCardDraft,
  type SourceMode,
  type ZhihuAnswerRef
} from "../adapters/zhihu/mapping";

export type CardKind = "experience" | "partial" | "overview" | "unconfirmed";
export type StalenessKind = "none" | "hint" | "unknown";

export interface StalenessHint {
  readonly kind: StalenessKind;
  readonly text: string;
}

export interface StalenessInput {
  readonly answeredMajor?: number;
  readonly currentMajor?: number;
  readonly deprecated?: boolean;
  readonly builtinNow?: boolean;
  readonly stillValid?: boolean;
}

export interface CardOptions {
  readonly conditions?: readonly string[];
  readonly overview?: string;
  readonly suggestion?: string;
  readonly staleness?: StalenessInput;
}

export interface ExperienceCardView {
  readonly kind: CardKind;
  readonly mode: SourceMode;
  readonly sourceId: string;
  readonly title: string | null;
  readonly author: ExperienceCardDraft["authorDisplay"];
  readonly time: {
    readonly value: string | null;
    readonly label: string;
    readonly staleness: StalenessHint;
  };
  readonly conditions: ExperienceCardDraft["conditions"];
  readonly original: {
    readonly text: string | null;
    readonly isOverview: boolean;
  };
  readonly overview: {
    readonly text: string | null;
    readonly backtrace: string | null;
  };
  readonly suggestion: string | null;
  readonly canonicalUrl: string | null;
  readonly verifiable: boolean;
  readonly missingFields: ExperienceCardDraft["missingFields"];
  readonly canOpenOriginal: boolean;
  readonly selectionReason: string | null;
}

function buildStaleness(draft: ExperienceCardDraft, input: StalenessInput = {}): StalenessHint {
  if (input.stillValid) {
    return { kind: "none", text: "" };
  }
  const timeValue = draft.answeredAt.kind === "known" ? draft.answeredAt.value : null;
  if (!timeValue) {
    return { kind: "unknown", text: "时间未知" };
  }
  const hasVersions = input.answeredMajor !== undefined && input.currentMajor !== undefined;
  if (!hasVersions) {
    if (input.deprecated || input.builtinNow) {
      const reason = input.deprecated ? "涉及已废弃接口或插件" : "原文功能已被官方内置";
      return { kind: "hint", text: `这条写于 ${timeValue}；${reason}，请按当前版本核对等价做法。` };
    }
    return { kind: "unknown", text: "时间未知" };
  }
  const answeredMajor = input.answeredMajor;
  const currentMajor = input.currentMajor;
  const span = currentMajor - answeredMajor;
  if (span >= 2 || input.deprecated || input.builtinNow) {
    const reason = input.deprecated
      ? "涉及已废弃接口或插件"
      : input.builtinNow
        ? "原文功能已被官方内置"
        : "跨越多个大版本";
    return {
      kind: "hint",
      text: `这条写于 ${timeValue}（v${answeredMajor}），当前是 v${currentMajor}；${reason}，请按当前版本的等价做法核对。`
    };
  }
  return { kind: "none", text: "" };
}

export function buildExperienceCard(ref: ZhihuAnswerRef, options: CardOptions = {}): ExperienceCardView {
  const draft = toExperienceCard(
    ref,
    options.conditions === undefined ? {} : { conditions: options.conditions }
  );
  const hasVerbatimExcerpt = draft.excerpt.kind === "verbatim";
  const overviewText = options.overview?.trim();
  const hasOverview = overviewText !== undefined && overviewText.length > 0;
  const overviewBacktrace = hasOverview && hasVerbatimExcerpt ? draft.excerpt.text : null;

  // 无定位摘录或链接不可核验 → 概述；有概述但无法回溯 → 相关但未确认支持。
  const overviewOnly = !hasVerbatimExcerpt || !draft.verifiable;
  const kind: CardKind = overviewOnly
    ? hasOverview && !hasVerbatimExcerpt
      ? "unconfirmed"
      : "overview"
    : draft.missingFields.length > 0
      ? "partial"
      : "experience";

  return {
    kind,
    mode: draft.mode,
    sourceId: draft.sourceId,
    title: normalizeTitle(ref.title),
    author: draft.authorDisplay,
    time: {
      value: draft.answeredAt.kind === "known" ? draft.answeredAt.value : null,
      label: draft.answeredAt.kind === "missing" ? draft.answeredAt.label : "",
      staleness: buildStaleness(draft, options.staleness)
    },
    conditions: draft.conditions,
    original: hasVerbatimExcerpt
      ? { text: draft.excerpt.text, isOverview: false }
      : { text: draft.overviewText, isOverview: true },
    overview: {
      text: hasOverview ? overviewText ?? null : null,
      backtrace: overviewBacktrace
    },
    suggestion: options.suggestion?.trim() ?? null,
    canonicalUrl: draft.canonicalUrl,
    verifiable: draft.verifiable,
    missingFields: draft.missingFields,
    canOpenOriginal: draft.verifiable && draft.canonicalUrl !== null,
    selectionReason: draft.selectionReason
  };
}
