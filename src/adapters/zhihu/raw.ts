/**
 * 知乎站内搜索原始 Item → ZhihuAnswerRef（002/design.md 适配器接线）。
 * 字段语义：ContentText 为摘要（含 <em> 高亮），EditTime 为秒级时间戳，VoteUpCount 不进经验卡。
 */

import {
  answeredAtFromEpoch,
  normalizeExcerpt,
  normalizeHttpsUrl,
  normalizeTitle,
  type SourceMode,
  type ZhihuAnswerRef
} from "./mapping";

export interface RawZhihuItem {
  readonly ContentID?: string;
  readonly ContentType?: string;
  readonly Title?: string;
  readonly ContentText?: string;
  readonly Url?: string;
  readonly AuthorName?: string;
  readonly AuthorBadgeText?: string;
  readonly CreateTime?: number;
  readonly EditTime?: number;
  readonly VoteUpCount?: number;
  readonly CommentInfoList?: readonly unknown[];
  readonly SelectionReason?: string;
}

export interface RefContext {
  readonly fetchedAt: string;
  readonly mode: SourceMode;
}

const QUESTION_PATTERN = /\/question\/(\d+)/;
const ANSWER_PATTERN = /\/answer\/(\d+)/;

export function parseQuestionId(url: string): string | null {
  const match = QUESTION_PATTERN.exec(url);
  return match?.[1] ?? null;
}

export function parseAnswerId(url: string): string | null {
  const match = ANSWER_PATTERN.exec(url);
  return match?.[1] ?? null;
}

/** 无有效答案标识的条目返回 null，由适配器丢弃。 */
export function toZhihuAnswerRef(raw: RawZhihuItem, context: RefContext): ZhihuAnswerRef | null {
  const url = typeof raw.Url === "string" ? raw.Url : "";
  const contentId = typeof raw.ContentID === "string" ? raw.ContentID.trim() : "";
  const answerId = contentId.length > 0 ? contentId : parseAnswerId(url) ?? "";
  if (answerId.length === 0) {
    return null;
  }

  const questionId = parseQuestionId(url) ?? "";
  const authorName = typeof raw.AuthorName === "string" ? raw.AuthorName.trim() : "";
  const badgeText = typeof raw.AuthorBadgeText === "string" ? raw.AuthorBadgeText.trim() : "";
  const author =
    authorName.length > 0
      ? { name: authorName, url: null, badge: badgeText.length > 0 ? badgeText : null }
      : null;
  // 回答时间优先发布时间 CreateTime，缺失回退最后编辑 EditTime（002/design.md 映射细则）。
  const createTime = typeof raw.CreateTime === "number" && raw.CreateTime > 0 ? raw.CreateTime : null;
  const editTime = typeof raw.EditTime === "number" && raw.EditTime > 0 ? raw.EditTime : null;
  const answeredAt = answeredAtFromEpoch(createTime ?? editTime);
  const excerpt = typeof raw.ContentText === "string" ? normalizeExcerpt(raw.ContentText) : "";

  return {
    answerId,
    questionId,
    url: normalizeHttpsUrl(url) ?? "",
    title: normalizeTitle(raw.Title),
    author,
    answeredAt,
    excerpt,
    excerptKind: "located",
    fetchedAt: context.fetchedAt,
    mode: context.mode,
    selectionReason:
      typeof raw.SelectionReason === "string" && raw.SelectionReason.trim().length > 0
        ? raw.SelectionReason.trim()
        : null
  };
}
