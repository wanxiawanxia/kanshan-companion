import { invoke } from "@tauri-apps/api/core";

export interface ZhihuOAuthUser {
  readonly uid: string;
  readonly fullname: string;
  readonly headline: string;
  readonly avatarUrl: string;
}

export interface ZhihuOAuthView {
  readonly configured: boolean;
  readonly keyringAvailable: boolean;
  readonly loggedIn: boolean;
  readonly redirectUri: string;
  readonly appId: string;
  readonly user: ZhihuOAuthUser | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** 头像只接受知乎图片域名下的 https 地址，其余一律按空值处理。 */
export function safeZhihuAvatar(raw: string): string {
  if (!raw) return "";
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password) return "";
    const host = url.hostname;
    const allowed =
      host === "zhimg.com" ||
      host.endsWith(".zhimg.com") ||
      host === "zhihu.com" ||
      host.endsWith(".zhihu.com");
    return allowed ? url.toString() : "";
  } catch {
    return "";
  }
}

export function parseZhihuOAuthUser(value: unknown): ZhihuOAuthUser | null {
  if (!isRecord(value)) return null;
  const uid =
    typeof value.uid === "string"
      ? value.uid
      : typeof value.uid === "number" && Number.isFinite(value.uid)
        ? String(value.uid)
        : "";
  if (!uid) return null;
  return {
    uid,
    fullname: text(value.fullname),
    headline: text(value.headline),
    avatarUrl: safeZhihuAvatar(text(value.avatarUrl))
  };
}

export function parseZhihuOAuthView(value: unknown): ZhihuOAuthView | null {
  if (!isRecord(value)) return null;
  if (
    typeof value.configured !== "boolean" ||
    typeof value.keyringAvailable !== "boolean" ||
    typeof value.loggedIn !== "boolean" ||
    typeof value.redirectUri !== "string"
  ) {
    return null;
  }
  return {
    configured: value.configured,
    keyringAvailable: value.keyringAvailable,
    loggedIn: value.loggedIn,
    redirectUri: value.redirectUri,
    appId: text(value.appId),
    user: parseZhihuOAuthUser(value.user)
  };
}

/** 本地核心返回 { code, message } 结构，这里统一成可展示的中文文案。 */
export function zhihuOAuthErrorText(caught: unknown): string {
  if (isRecord(caught) && typeof caught.message === "string" && caught.message) {
    return caught.message;
  }
  if (caught instanceof Error && caught.message) return caught.message;
  if (typeof caught === "string" && caught) return caught;
  return "知乎登录失败，请稍后再试";
}

async function invokeView(
  command: string,
  args?: Record<string, unknown>
): Promise<ZhihuOAuthView> {
  const value = await invoke<unknown>(command, args);
  const parsed = parseZhihuOAuthView(value);
  if (!parsed) throw new Error("知乎登录状态格式无效");
  return parsed;
}

export function getZhihuOAuthStatus(): Promise<ZhihuOAuthView> {
  return invokeView("zhihu_oauth_status");
}

export function saveZhihuOAuthApp(appId: string, appKey: string): Promise<ZhihuOAuthView> {
  return invokeView("save_zhihu_oauth_app", { appId, appKey });
}

export function clearZhihuOAuthApp(): Promise<ZhihuOAuthView> {
  return invokeView("clear_zhihu_oauth_app");
}

export function logoutZhihuOAuth(): Promise<ZhihuOAuthView> {
  return invokeView("zhihu_oauth_logout");
}

export async function startZhihuOAuthLogin(): Promise<ZhihuOAuthUser> {
  const value = await invoke<unknown>("zhihu_oauth_login");
  const user = parseZhihuOAuthUser(value);
  if (!user) throw new Error("知乎用户信息格式无效");
  return user;
}
