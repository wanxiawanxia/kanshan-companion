import { describe, expect, it } from "vitest";

import {
  parseZhihuAuthorizeUrl,
  parseZhihuOAuthUser,
  parseZhihuOAuthView,
  safeAuthorizeUrl,
  safeZhihuAvatar,
  zhihuOAuthErrorText
} from "../src/zhihu/oauth";

describe("知乎登录状态解析", () => {
  it("parses a full login view", () => {
    const view = parseZhihuOAuthView({
      configured: true,
      keyringAvailable: true,
      loggedIn: true,
      redirectUri: "http://127.0.0.1:53682/callback",
      appId: "app-1",
      user: {
        uid: "969570047710216200",
        fullname: "用户昵称",
        headline: "一句话介绍",
        avatarUrl: "https://picx.zhimg.com/example.jpg"
      }
    });
    expect(view).toEqual({
      configured: true,
      keyringAvailable: true,
      loggedIn: true,
      redirectUri: "http://127.0.0.1:53682/callback",
      appId: "app-1",
      user: {
        uid: "969570047710216200",
        fullname: "用户昵称",
        headline: "一句话介绍",
        avatarUrl: "https://picx.zhimg.com/example.jpg"
      }
    });
  });

  it("rejects malformed views and missing flags", () => {
    expect(parseZhihuOAuthView(null)).toBeNull();
    expect(
      parseZhihuOAuthView({ configured: true, keyringAvailable: true, loggedIn: "yes" })
    ).toBeNull();
    expect(
      parseZhihuOAuthView({
        configured: true,
        keyringAvailable: true,
        loggedIn: false,
        redirectUri: "http://127.0.0.1:53682/callback"
      })?.user
    ).toBeNull();
  });

  it("keeps large uid as string and tolerates missing identity", () => {
    expect(parseZhihuOAuthUser({ uid: "969570047710216200" })?.uid).toBe(
      "969570047710216200"
    );
    expect(parseZhihuOAuthUser({ uid: 42 })?.uid).toBe("42");
    expect(parseZhihuOAuthUser({ fullname: "只有昵称" })?.uid).toBe("");
    expect(parseZhihuOAuthUser({ headline: "只有简介" })?.headline).toBe("只有简介");
    expect(parseZhihuOAuthUser({})).toBeNull();
    expect(parseZhihuOAuthUser({ uid: "" })).toBeNull();
  });

  it("only accepts zhihu https avatars", () => {
    expect(safeZhihuAvatar("https://picx.zhimg.com/a.jpg")).toBe(
      "https://picx.zhimg.com/a.jpg"
    );
    expect(safeZhihuAvatar("https://www.zhihu.com/a.jpg")).toBe(
      "https://www.zhihu.com/a.jpg"
    );
    expect(safeZhihuAvatar("http://picx.zhimg.com/a.jpg")).toBe("");
    expect(safeZhihuAvatar("https://evil.example/a.jpg")).toBe("");
    expect(safeZhihuAvatar("javascript:alert(1)")).toBe("");
    expect(safeZhihuAvatar("")).toBe("");
    expect(
      parseZhihuOAuthUser({ uid: "1", avatarUrl: "https://evil.example/a.jpg" })?.avatarUrl
    ).toBe("");
  });

  it("formats local-core errors into readable text", () => {
    expect(zhihuOAuthErrorText({ code: "ZHIHU_OAUTH_TIMEOUT", message: "等待超时" })).toBe(
      "等待超时"
    );
    expect(zhihuOAuthErrorText(new Error("知乎用户信息格式无效"))).toBe(
      "知乎用户信息格式无效"
    );
    expect(zhihuOAuthErrorText("端口被占用")).toBe("端口被占用");
    expect(zhihuOAuthErrorText(null)).toBe("知乎登录失败，请稍后再试");
  });

  it("accepts only the official authorize url", () => {
    const authorize = parseZhihuAuthorizeUrl({
      authorizeUrl:
        "https://openapi.zhihu.com/authorize?redirect_uri=https%3A%2F%2Fexample.com%2Fcb&app_id=a&response_type=code"
    });
    expect(authorize).toContain("openapi.zhihu.com/authorize");
    expect(parseZhihuAuthorizeUrl({ authorizeUrl: "http://openapi.zhihu.com/x" })).toBeNull();
    expect(parseZhihuAuthorizeUrl({ authorizeUrl: "javascript:alert(1)" })).toBeNull();
    expect(parseZhihuAuthorizeUrl({})).toBeNull();

    expect(
      safeAuthorizeUrl(
        "https://openapi.zhihu.com/authorize?redirect_uri=https%3A%2F%2Fexample.com%2Fcb&app_id=a"
      )
    ).toContain("https://openapi.zhihu.com/authorize");
    expect(safeAuthorizeUrl("https://evil.example/authorize")).toBe("");
    expect(safeAuthorizeUrl("http://openapi.zhihu.com/authorize")).toBe("");
  });
});
