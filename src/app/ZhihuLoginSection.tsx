import { useEffect, useState } from "react";

import {
  clearZhihuOAuthApp,
  getZhihuOAuthStatus,
  logoutZhihuOAuth,
  saveZhihuOAuthApp,
  startZhihuOAuthLogin,
  zhihuOAuthErrorText,
  type ZhihuOAuthView
} from "../zhihu/oauth";

export function ZhihuLoginSection() {
  const [view, setView] = useState<ZhihuOAuthView | null>(null);
  const [appId, setAppId] = useState("");
  const [appKey, setAppKey] = useState("");
  const [editing, setEditing] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loggingIn, setLoggingIn] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getZhihuOAuthStatus()
      .then((next) => {
        if (!active) return;
        setView(next);
        setAppId((current) => current || next.appId);
      })
      .catch((caught) => {
        if (active) setError(zhihuOAuthErrorText(caught));
      });
    return () => {
      active = false;
    };
  }, []);

  const save = async () => {
    if (!appId.trim() || !appKey.trim()) {
      setError("请填写应用标识和应用密钥");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const next = await saveZhihuOAuthApp(appId.trim(), appKey.trim());
      setView(next);
      setAppKey("");
      setEditing(false);
      setConfirmClear(false);
      setNotice("应用凭证已保存，可以开始知乎授权");
    } catch (caught) {
      setError(zhihuOAuthErrorText(caught));
    } finally {
      setBusy(false);
    }
  };

  const clearApp = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const next = await clearZhihuOAuthApp();
      setView(next);
      setAppId("");
      setAppKey("");
      setEditing(true);
      setConfirmClear(false);
      setNotice("知乎登录配置已清除");
    } catch (caught) {
      setError(zhihuOAuthErrorText(caught));
    } finally {
      setBusy(false);
    }
  };

  const login = async () => {
    setLoggingIn(true);
    setError(null);
    setNotice(null);
    try {
      const user = await startZhihuOAuthLogin();
      setView((current) => current && { ...current, loggedIn: true, user });
      setNotice(`已用知乎账号登录${user.fullname ? `：${user.fullname}` : ""}`);
    } catch (caught) {
      setError(zhihuOAuthErrorText(caught));
    } finally {
      setLoggingIn(false);
    }
  };

  const logout = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      setView(await logoutZhihuOAuth());
      setNotice("已退出知乎登录，应用凭证仍保留");
    } catch (caught) {
      setError(zhihuOAuthErrorText(caught));
    } finally {
      setBusy(false);
    }
  };

  const copyRedirect = async () => {
    if (!view?.redirectUri) return;
    if (!navigator.clipboard) {
      setNotice("当前环境不支持复制，请手动选择地址复制");
      return;
    }
    try {
      await navigator.clipboard.writeText(view.redirectUri);
      setNotice("回调地址已复制");
    } catch {
      setNotice("复制失败，请手动选择地址复制");
    }
  };

  if (!view) {
    return (
      <div className="zhihu-login" aria-label="知乎登录">
        <h4>知乎登录</h4>
        <p className="tool-note">{error ?? "正在读取知乎登录状态…"}</p>
      </div>
    );
  }

  const configured = view.configured;
  const showForm = !configured || editing;

  return (
    <div className="zhihu-login" aria-label="知乎登录">
      <div className="zhihu-login-head">
        <h4>知乎登录</h4>
        <span className={`tool-chip ${view.user ? "ok" : configured ? "warn" : ""}`}>
          {view.user ? "已登录" : configured ? "已配置，未登录" : "未配置"}
        </span>
      </div>

      {view.user ? (
        <div className="zhihu-user">
          {view.user.avatarUrl ? (
            <img
              className="zhihu-avatar"
              src={view.user.avatarUrl}
              alt=""
              referrerPolicy="no-referrer"
              loading="lazy"
            />
          ) : (
            <span className="zhihu-avatar placeholder" aria-hidden="true">
              {(view.user.fullname || "知").slice(0, 1)}
            </span>
          )}
          <div>
            <strong>{view.user.fullname || "知乎用户"}</strong>
            {view.user.headline ? <p>{view.user.headline}</p> : null}
            <span className="tool-chip">知乎 ID {view.user.uid}</span>
          </div>
        </div>
      ) : null}

      <p className="tool-note zhihu-redirect">
        授权回调地址（须与赛事页面登记值完全一致）：
        <code>{view.redirectUri}</code>
        <button type="button" className="tool-btn link" onClick={() => void copyRedirect()}>
          复制
        </button>
      </p>

      {showForm ? (
        <>
          <label className="tool-field">
            <span>应用标识 App ID</span>
            <input
              type="text"
              value={appId}
              autoComplete="off"
              placeholder="赛事页面分配的应用标识"
              onChange={(event) => setAppId(event.target.value)}
            />
          </label>
          <label className="tool-field">
            <span>应用密钥 App Key</span>
            <input
              type="password"
              value={appKey}
              autoComplete="new-password"
              placeholder={configured ? "已保存，填写新值可替换" : "只保存到系统凭据管理器"}
              onChange={(event) => setAppKey(event.target.value)}
            />
          </label>
          <div className="tool-actions">
            <button
              type="button"
              className="tool-btn primary"
              disabled={busy}
              onClick={() => void save()}
            >
              保存应用凭证
            </button>
            {configured ? (
              <button
                type="button"
                className="tool-btn"
                disabled={busy}
                onClick={() => {
                  setEditing(false);
                  setAppKey("");
                  setError(null);
                }}
              >
                取消
              </button>
            ) : null}
          </div>
        </>
      ) : (
        <div className="tool-actions">
          {view.loggedIn ? (
            <button
              type="button"
              className="tool-btn"
              disabled={busy || loggingIn}
              onClick={() => void logout()}
            >
              退出知乎登录
            </button>
          ) : (
            <button
              type="button"
              className="tool-btn primary"
              disabled={busy || loggingIn}
              onClick={() => void login()}
            >
              {loggingIn ? "等待浏览器授权…" : "开始知乎授权"}
            </button>
          )}
          <button
            type="button"
            className="tool-btn"
            disabled={busy || loggingIn}
            onClick={() => setEditing(true)}
          >
            更换应用凭证
          </button>
          <button
            type="button"
            className="tool-btn"
            disabled={busy || loggingIn}
            onClick={() => setConfirmClear(true)}
          >
            清除登录配置
          </button>
        </div>
      )}

      {loggingIn ? (
        <p className="tool-note">
          已在系统浏览器打开知乎授权页，请完成登录并确认授权，最长等待 3 分钟。
        </p>
      ) : null}

      {confirmClear ? (
        <div className="tool-confirm" role="alertdialog" aria-label="确认清除知乎登录配置">
          <p>将清除应用标识、应用密钥与登录令牌，需要重新配置才能登录。</p>
          <div className="tool-drawer-actions">
            <button
              type="button"
              className="tool-btn danger"
              disabled={busy}
              onClick={() => void clearApp()}
            >
              确认清除
            </button>
            <button type="button" className="tool-btn" onClick={() => setConfirmClear(false)}>
              取消
            </button>
          </div>
        </div>
      ) : null}

      {view.keyringAvailable ? null : (
        <p className="tool-note warn">系统凭据存储不可用，无法保存应用密钥或登录状态。</p>
      )}
      {error ? (
        <p className="tool-error" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="tool-note" role="status">
          {notice}
        </p>
      ) : null}
    </div>
  );
}
