import { useEffect, useState } from "react";

import { openExternal } from "../shell/shellApi";
import {
  beginZhihuOAuth,
  clearZhihuOAuthApp,
  completeZhihuOAuth,
  getZhihuOAuthStatus,
  logoutZhihuOAuth,
  safeAuthorizeUrl,
  saveZhihuOAuthApp,
  zhihuOAuthErrorText,
  type ZhihuOAuthView
} from "../zhihu/oauth";

export function ZhihuLoginSection() {
  const [view, setView] = useState<ZhihuOAuthView | null>(null);
  const [appId, setAppId] = useState("");
  const [appKey, setAppKey] = useState("");
  const [redirectUri, setRedirectUri] = useState("");
  const [editing, setEditing] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [busy, setBusy] = useState(false);
  const [authorizing, setAuthorizing] = useState(false);
  const [authorizeUrl, setAuthorizeUrl] = useState("");
  const [codeInput, setCodeInput] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getZhihuOAuthStatus()
      .then((next) => {
        if (!active) return;
        setView(next);
        setAppId((current) => current || next.appId);
        setRedirectUri((current) => current || next.redirectUri);
      })
      .catch((caught) => {
        if (active) setError(zhihuOAuthErrorText(caught));
      });
    return () => {
      active = false;
    };
  }, []);

  const save = async () => {
    if (!appId.trim() || !appKey.trim() || !redirectUri.trim()) {
      setError("请填写应用标识、应用密钥和公网回调地址");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const next = await saveZhihuOAuthApp(
        appId.trim(),
        appKey.trim(),
        redirectUri.trim()
      );
      setView(next);
      setAppKey("");
      setEditing(false);
      setConfirmClear(false);
      setAuthorizing(false);
      setAuthorizeUrl("");
      setCodeInput("");
      setNotice("应用凭证与回调地址已保存，可以开始知乎授权");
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
      setRedirectUri("");
      setEditing(true);
      setConfirmClear(false);
      setAuthorizing(false);
      setAuthorizeUrl("");
      setCodeInput("");
      setNotice("知乎登录配置已清除");
    } catch (caught) {
      setError(zhihuOAuthErrorText(caught));
    } finally {
      setBusy(false);
    }
  };

  const begin = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const url = await beginZhihuOAuth();
      setAuthorizeUrl(url);
      setAuthorizing(true);
      setNotice("已打开系统浏览器，请完成知乎登录与授权");
    } catch (caught) {
      setError(zhihuOAuthErrorText(caught));
    } finally {
      setBusy(false);
    }
  };

  const complete = async () => {
    if (!codeInput.trim()) {
      setError("请粘贴授权码或完整回调地址");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const user = await completeZhihuOAuth(codeInput.trim());
      setView((current) => current && { ...current, loggedIn: true, user });
      setAuthorizing(false);
      setAuthorizeUrl("");
      setCodeInput("");
      setNotice(`已用知乎账号登录${user.fullname ? `：${user.fullname}` : ""}`);
    } catch (caught) {
      setError(zhihuOAuthErrorText(caught));
    } finally {
      setBusy(false);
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
    const target = (view?.redirectUri ?? "").trim() || redirectUri.trim();
    if (!target) return;
    if (!navigator.clipboard) {
      setNotice("当前环境不支持复制，请手动选择地址复制");
      return;
    }
    try {
      await navigator.clipboard.writeText(target);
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
  const fallbackUrl = safeAuthorizeUrl(authorizeUrl);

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
            {view.user.uid ? <span className="tool-chip">知乎 ID {view.user.uid}</span> : null}
          </div>
        </div>
      ) : null}

      {view.redirectUri ? (
        <p className="tool-note zhihu-redirect">
          已登记回调地址：
          <code>{view.redirectUri}</code>
          <button type="button" className="tool-btn link" onClick={() => void copyRedirect()}>
            复制
          </button>
        </p>
      ) : null}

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
          <label className="tool-field">
            <span>公网回调地址</span>
            <input
              type="url"
              value={redirectUri}
              autoComplete="off"
              placeholder="填你登记过的公网地址（可直接用作品地址）"
              onChange={(event) => setRedirectUri(event.target.value)}
            />
          </label>
          <p className="tool-note">
            填赛事页面登记过的公网 https 地址，可以直接用你的作品公网地址；本机地址和
            http 地址会被拒绝。授权后浏览器会停在该地址并带上授权码。
          </p>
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
      ) : null}

      {configured && !showForm ? (
        <div className="tool-actions">
          {view.loggedIn ? (
            <button
              type="button"
              className="tool-btn"
              disabled={busy}
              onClick={() => void logout()}
            >
              退出知乎登录
            </button>
          ) : (
            <button
              type="button"
              className="tool-btn primary"
              disabled={busy || authorizing}
              onClick={() => void begin()}
            >
              {authorizing ? "重新打开授权页" : "开始知乎授权"}
            </button>
          )}
          <button
            type="button"
            className="tool-btn"
            disabled={busy || authorizing}
            onClick={() => setEditing(true)}
          >
            更换应用凭证
          </button>
          <button
            type="button"
            className="tool-btn"
            disabled={busy || authorizing}
            onClick={() => setConfirmClear(true)}
          >
            清除登录配置
          </button>
        </div>
      ) : null}

      {authorizing && !view.loggedIn ? (
        <div className="zhihu-code-panel">
          <p className="tool-note">
            在浏览器里完成授权后，浏览器会停在回调地址（作品页）并带上
            <code>?authorization_code=…</code>：复制地址栏整段地址，或只复制授权码，粘到下面。
          </p>
          {fallbackUrl ? (
            <button
              type="button"
              className="tool-btn link"
              onClick={() => void openExternal(fallbackUrl)}
            >
              浏览器没打开？点这里重新打开授权页
            </button>
          ) : null}
          <label className="tool-field">
            <span>授权码或完整回调地址</span>
            <input
              type="text"
              value={codeInput}
              autoComplete="off"
              spellCheck={false}
              placeholder="粘贴 https://你的作品地址?authorization_code=… 或只粘贴授权码"
              onChange={(event) => setCodeInput(event.target.value)}
            />
          </label>
          <p className="tool-note">
            如果作品页跳转后地址栏丢了参数，用浏览器“后退”回到带
            authorization_code 的那一页再复制。
          </p>
          <div className="tool-actions">
            <button
              type="button"
              className="tool-btn primary"
              disabled={busy || !codeInput.trim()}
              onClick={() => void complete()}
            >
              完成登录
            </button>
            <button
              type="button"
              className="tool-btn"
              disabled={busy}
              onClick={() => {
                setAuthorizing(false);
                setAuthorizeUrl("");
                setCodeInput("");
                setError(null);
              }}
            >
              取消
            </button>
          </div>
        </div>
      ) : null}

      {confirmClear ? (
        <div className="tool-confirm" role="alertdialog" aria-label="确认清除知乎登录配置">
          <p>将清除应用标识、应用密钥、回调地址与登录令牌，需要重新配置才能登录。</p>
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
