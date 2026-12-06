/**
 * Z3：ZhihuAnswerRef → 经验卡五要素映射（openspec/changes/002-zhihu-source/design.md 映射细则）。
 * 缺失以可辨识联合显式表达并携带标注词，不填空串或默认值；
 * 摘录仅剥除高亮标记（规范化，非改写），其余字符逐字保留。
 */

export type SourceMode = "live" | "snapshot" | "user-url";
export type ExcerptKind = "located" | "summary";

export interface ZhihuAnswerRef {
  readonly answerId: string;
  readonly questionId: string;
  readonly url: string;
  readonly title?: string | null;
  readonly author: { readonly name: string; readonly url: string | null; readonly badge?: string | null } | null;
  readonly answeredAt: string | null;
  readonly excerpt: string;
  readonly excerptKind?: ExcerptKind;
  readonly fetchedAt: string;
  readonly mode: SourceMode;
  readonly selectionReason?: string | null;
}

export type MissingField = "author" | "answeredAt" | "conditions" | "url" | "excerpt";

export interface KnownAuthor {
  readonly kind: "known";
  readonly name: string;
  readonly url: string | null;
  readonly badge: string | null;
}

export interface ExperienceCardDraft {
  readonly sourceId: string;
  readonly mode: SourceMode;
  readonly fetchedAt: string;
  readonly authorDisplay:
    | KnownAuthor
    | { readonly kind: "missing"; readonly label: "作者信息不可用" };
  readonly answeredAt:
    | { readonly kind: "known"; readonly value: string }
    | { readonly kind: "missing"; readonly label: "时间未知" };
  readonly conditions:
    | { readonly kind: "stated"; readonly items: readonly string[] }
    | { readonly kind: "missing"; readonly label: "条件未说明" };
  readonly excerpt:
    | { readonly kind: "verbatim"; readonly text: string }
    | { readonly kind: "missing"; readonly label: "概述" };
  /** summary 来源的概述文本；located 或缺失时为 null。 */
  readonly overviewText: string | null;
  readonly canonicalUrl: string | null;
  /** canonicalUrl 为 null 时不可核验，展示层必须降级为概述。 */
  readonly verifiable: boolean;
  readonly missingFields: readonly MissingField[];
  readonly selectionReason: string | null;
}

export interface MappingOptions {
  /** 调用方提供的适用条件（未来由抽取器或用户补充）；缺省走「条件未说明」。 */
  readonly conditions?: readonly string[];
}

/** 剥除高亮标记（大小写不敏感、允许属性）；仅删标签、其余逐字保留。 */
export function normalizeExcerpt(raw: string): string {
  return raw.replace(/<em(?:\s[^>]*)?\/?>|<\/em\s*>/gi, "");
}

/** 空白或非 https 链接归一为 null；剥除 utm_* 追踪参数（design 映射细则：原文链接）。 */
export function normalizeHttpsUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") {
      return null;
    }
    for (const key of [...parsed.searchParams.keys()]) {
      if (key.toLowerCase().startsWith("utm_")) {
        parsed.searchParams.delete(key);
      }
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/** 标题只做首尾空白与站点后缀归一，其余字符逐字保留；空白标题视为缺失。 */
export function normalizeTitle(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") {
    return null;
  }
  const trimmed = raw.replace(/\s+-\s*知乎$/u, "").trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** 秒级时间戳 → ISO 年月（UTC）；非整数、非正、或年份超出 1900—2100 返回 null。 */
export function answeredAtFromEpoch(seconds: number | null | undefined): string | null {
  if (typeof seconds !== "number" || !Number.isInteger(seconds) || seconds <= 0) {
    return null;
  }
  const date = new Date(seconds * 1000);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  const year = date.getUTCFullYear();
  if (year < 1900 || year > 2100) {
    return null;
  }
  const month = `${date.getUTCMonth() + 1}`.padStart(2, "0");
  return `${year}-${month}`;
}

const ANSWERED_AT_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** 只接受合法 YYYY-MM 且年份在 1900—2100；否则视为缺失。 */
export function normalizeAnsweredAt(raw: string | null): string | null {
  if (!raw) {
    return null;
  }
  const value = raw.trim();
  const match = ANSWERED_AT_PATTERN.exec(value);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  if (year < 1900 || year > 2100) {
    return null;
  }
  return value;
}

export function toExperienceCard(ref: ZhihuAnswerRef, options: MappingOptions = {}): ExperienceCardDraft {
  const missingFields: MissingField[] = [];

  const author = ref.author;
  const authorName = author?.name.trim() ?? "";
  const authorValid = author !== null && authorName.length > 0;
  const badgeText = author?.badge?.trim() ?? "";
  const authorDisplay = authorValid && author
    ? ({
        kind: "known",
        name: authorName,
        url: normalizeHttpsUrl(author.url ?? ""),
        badge: badgeText.length > 0 ? badgeText : null
      } as const)
    : ({ kind: "missing", label: "作者信息不可用" } as const);
  if (!authorValid) {
    missingFields.push("author");
  }

  const answeredAtValue = normalizeAnsweredAt(ref.answeredAt);
  const answeredAt = answeredAtValue
    ? ({ kind: "known", value: answeredAtValue } as const)
    : ({ kind: "missing", label: "时间未知" } as const);
  if (answeredAtValue === null) {
    missingFields.push("answeredAt");
  }

  const providedConditions = (options.conditions ?? [])
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  const conditions =
    providedConditions.length > 0
      ? ({ kind: "stated", items: providedConditions } as const)
      : ({ kind: "missing", label: "条件未说明" } as const);
  if (providedConditions.length === 0) {
    missingFields.push("conditions");
  }

  const canonicalUrl = normalizeHttpsUrl(ref.url);
  if (canonicalUrl === null) {
    missingFields.push("url");
  }

  const excerptText = normalizeExcerpt(ref.excerpt);
  const excerptPresent = excerptText.trim().length > 0;
  const summaryOnly = ref.excerptKind === "summary";
  const overviewOnly = summaryOnly || !excerptPresent;
  const excerpt = overviewOnly
    ? ({ kind: "missing", label: "概述" } as const)
    : ({ kind: "verbatim", text: excerptText } as const);
  const overviewText = summaryOnly && excerptPresent ? excerptText : null;
  if (overviewOnly) {
    missingFields.push("excerpt");
  }

  return {
    sourceId: ref.answerId,
    mode: ref.mode,
    fetchedAt: ref.fetchedAt,
    authorDisplay,
    answeredAt,
    conditions,
    excerpt,
    overviewText,
    canonicalUrl,
    verifiable: canonicalUrl !== null,
    missingFields,
    selectionReason: ref.selectionReason?.trim() || null
  };
}
