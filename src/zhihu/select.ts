import type { ZhihuItem } from "./api";

export interface SelectedZhihuItem {
  readonly item: ZhihuItem;
  readonly score: number;
  readonly reason: string;
}

function normalize(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

function queryTokens(query: string): string[] {
  return normalize(query)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length >= 2);
}

function relevance(item: ZhihuItem, query: string): number {
  const title = normalize(item.title);
  const excerpt = normalize(item.excerpt);
  const full = normalize(query);
  if (full.length > 0 && title.includes(full)) return 0.45;
  const tokens = queryTokens(query);
  if (tokens.length === 0) return 0;
  const titleHits = tokens.filter((token) => title.includes(token)).length;
  const excerptHits = tokens.filter((token) => excerpt.includes(token)).length;
  return Math.min(0.4, (titleHits / tokens.length) * 0.3 + (excerptHits / tokens.length) * 0.1);
}

function logScore(value: number, cap: number): number {
  if (value <= 0) return 0;
  return Math.min(cap, Math.log10(1 + value) / 4);
}

function ageDays(editTime: number): number | null {
  if (editTime <= 0) return null;
  const millis = Date.now() - editTime * 1000;
  if (!Number.isFinite(millis) || millis < 0) return 0;
  return millis / 86_400_000;
}

function scoreItem(item: ZhihuItem, query: string): { score: number; reason: string } {
  const relevanceScore = relevance(item, query);
  const authorityScore = ([0, 0.25, 0.2, 0.15, 0.1][item.authorityLevel] ?? 0);
  const voteScore = logScore(item.voteUpCount, 0.2);
  const commentScore = logScore(item.commentCount, 0.08);
  const officialScore = Math.min(0.08, Math.max(0, item.rankingScore) * 0.02);
  const days = ageDays(item.editTime);
  const freshness = days === null ? 0 : Math.max(0, 1 - days / 365) * 0.12;
  const score = relevanceScore + authorityScore + voteScore + commentScore + officialScore + freshness;

  const reasons: string[] = [];
  if (relevanceScore >= 0.25) reasons.push("与问题相关");
  if (item.authorityLevel >= 3) reasons.push(`权威等级 ${item.authorityLevel}`);
  if (item.voteUpCount >= 100) reasons.push(`赞同 ${item.voteUpCount}`);
  if (days !== null && days <= 180) reasons.push("近期内容");
  if (reasons.length === 0) reasons.push("可核验知乎来源");
  return { score, reason: reasons.slice(0, 2).join(" · ") };
}

export function selectZhihuItems(
  items: readonly ZhihuItem[],
  query: string,
  limit = 10
): readonly SelectedZhihuItem[] {
  const ranked = items
    .map((item) => ({ item, ...scoreItem(item, query) }))
    .sort((left, right) => right.score - left.score);
  const authorCounts = new Map<string, number>();
  const selected: SelectedZhihuItem[] = [];
  for (const entry of ranked) {
    const author = entry.item.authorName.trim() || "__unknown__";
    const count = authorCounts.get(author) ?? 0;
    if (count >= 2) continue;
    authorCounts.set(author, count + 1);
    selected.push(entry);
    if (selected.length >= limit) break;
  }
  return selected;
}
