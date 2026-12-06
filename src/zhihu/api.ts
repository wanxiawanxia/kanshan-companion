import { invoke } from "@tauri-apps/api/core";

export interface ZhihuConfigView {
  readonly configured: boolean;
  readonly keyringAvailable: boolean;
}

export interface ZhihuQuotaView {
  readonly apiId: string;
  readonly name: string;
  readonly total: number;
  readonly used: number;
  readonly remaining: number;
}

const SEARCH_CACHE_MS = 10 * 60 * 1000;
const searchCache = new Map<string, { at: number; items: readonly ZhihuItem[] }>();

export interface ZhihuItem {
  readonly title: string;
  readonly contentType: string;
  readonly contentId: string;
  readonly url: string;
  readonly excerpt: string;
  readonly authorName: string;
  readonly authorBadge: string;
  readonly voteUpCount: number;
  readonly commentCount: number;
  readonly authorityLevel: number;
  readonly editTime: number;
  readonly rankingScore: number;
}

function number(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function isZhihuUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return (
      url.protocol === "https:" &&
      (url.hostname === "zhihu.com" || url.hostname.endsWith(".zhihu.com")) &&
      !url.pathname.startsWith("//")
    );
  } catch {
    return false;
  }
}

function plainExcerpt(raw: string): string {
  return raw.replace(/<em(?:\s[^>]*)?\/?>|<\/em\s*>/gi, "").trim();
}

export function parseZhihuConfig(value: unknown): ZhihuConfigView | null {
  if (
    !isRecord(value) ||
    typeof value.configured !== "boolean" ||
    typeof value.keyringAvailable !== "boolean"
  ) {
    return null;
  }
  return {
    configured: value.configured,
    keyringAvailable: value.keyringAvailable
  };
}

export function parseZhihuItems(value: unknown): readonly ZhihuItem[] {
  if (!Array.isArray(value)) throw new Error("知乎返回格式无效");
  const items: ZhihuItem[] = [];
  for (const item of value) {
    if (!isRecord(item)) continue;
    const url = text(item.Url);
    if (!isZhihuUrl(url)) continue;
    items.push({
      title: text(item.Title),
      contentType: text(item.ContentType),
      contentId: text(item.ContentID),
      url,
      excerpt: plainExcerpt(text(item.ContentText)),
      authorName: text(item.AuthorName),
      authorBadge: text(item.AuthorBadgeText),
      voteUpCount: number(item.VoteUpCount),
      commentCount: number(item.CommentCount),
      authorityLevel: number(item.AuthorityLevel),
      editTime: number(item.EditTime ?? item.CreateTime),
      rankingScore: number(item.RankingScore)
    });
  }
  return items;
}

export async function getZhihuConfig(): Promise<ZhihuConfigView> {
  const value = await invoke<unknown>("get_zhihu_config");
  const parsed = parseZhihuConfig(value);
  if (!parsed) throw new Error("知乎配置格式无效");
  return parsed;
}

export async function saveZhihuSecret(secret: string): Promise<ZhihuConfigView> {
  const value = await invoke<unknown>("save_zhihu_access_secret", { secret });
  const parsed = parseZhihuConfig(value);
  if (!parsed) throw new Error("知乎配置格式无效");
  return parsed;
}

export async function clearZhihuSecret(): Promise<ZhihuConfigView> {
  const value = await invoke<unknown>("clear_zhihu_access_secret");
  const parsed = parseZhihuConfig(value);
  if (!parsed) throw new Error("知乎配置格式无效");
  return parsed;
}

export async function searchZhihu(query: string): Promise<readonly ZhihuItem[]> {
  const key = query.trim();
  const cached = searchCache.get(key);
  if (cached && Date.now() - cached.at < SEARCH_CACHE_MS) return cached.items;
  const value = await invoke<unknown>("zhihu_search", { query, limit: 10 });
  const items = parseZhihuItems(value);
  searchCache.set(key, { at: Date.now(), items });
  return items;
}

export function parseZhihuQuota(value: unknown): ZhihuQuotaView | null {
  if (!isRecord(value)) return null;
  const total = number(value.total);
  const used = number(value.used);
  const remaining = number(value.remaining);
  return {
    apiId: text(value.apiId),
    name: text(value.name),
    total,
    used,
    remaining
  };
}

export async function getZhihuQuota(): Promise<ZhihuQuotaView> {
  const value = await invoke<unknown>("zhihu_quota");
  const parsed = parseZhihuQuota(value);
  if (!parsed) throw new Error("知乎额度格式无效");
  return parsed;
}
