import { useEffect, useState } from "react";

import { openExternal } from "../shell/shellApi";
import { ZhihuLoginSection } from "./ZhihuLoginSection";
import {
  clearZhihuSecret,
  getZhihuConfig,
  getZhihuQuota,
  saveZhihuSecret,
  searchZhihu,
  type ZhihuConfigView,
  type ZhihuItem,
  type ZhihuQuotaView
} from "../zhihu/api";

export function ZhihuSection() {
  const [config, setConfig] = useState<ZhihuConfigView | null>(null);
  const [quota, setQuota] = useState<ZhihuQuotaView | null>(null);
  const [secret, setSecret] = useState("");
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<readonly ZhihuItem[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    getZhihuConfig()
      .then((value) => {
        if (!active) return;
        setConfig(value);
        if (value.configured) {
          getZhihuQuota()
            .then((next) => {
              if (active) setQuota(next);
            })
            .catch(() => {
              if (active) setQuota(null);
            });
        }
      })
      .catch(() => {
        if (active) setNotice("知乎配置不可用");
      });
    return () => {
      active = false;
    };
  }, []);

  const refreshQuota = async () => {
    try {
      setQuota(await getZhihuQuota());
    } catch {
      setQuota(null);
    }
  };

  const save = async () => {
    if (!secret.trim()) {
      setNotice("请输入知乎 Access Secret");
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      setConfig(await saveZhihuSecret(secret));
      setSecret("");
      setNotice("知乎 Access Secret 已保存到系统凭据管理器");
      await refreshQuota();
    } catch (caught) {
      setNotice(caught instanceof Error ? caught.message : "保存失败");
    } finally {
      setBusy(false);
    }
  };

  const clear = async () => {
    setBusy(true);
    setNotice(null);
    try {
      setConfig(await clearZhihuSecret());
      setQuota(null);
      setItems([]);
      setNotice("知乎 Access Secret 已清除");
    } catch (caught) {
      setNotice(caught instanceof Error ? caught.message : "清除失败");
    } finally {
      setBusy(false);
    }
  };

  const search = async () => {
    if (!query.trim()) {
      setNotice("请输入检索词");
      return;
    }
    setBusy(true);
    setNotice(null);
    setItems([]);
    try {
      const next = await searchZhihu(query);
      setItems(next);
      setNotice(next.length === 0 ? "没有检索到结果" : `检索到 ${next.length} 条结果`);
    } catch (caught) {
      setNotice(caught instanceof Error ? caught.message : "知乎检索失败");
      await refreshQuota();
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="tool-drawer-section zhihu-section" aria-label="知乎数据">
      <h3>知乎数据</h3>
      <ZhihuLoginSection />
      <p className="tool-note">
        Access Secret 只保存在 Windows 凭据管理器；这里只做实时检索测试，不上传聊天内容。
      </p>
      <div className="tool-field">
        <span>知乎 Access Secret</span>
        <input
          type="password"
          value={secret}
          autoComplete="off"
          placeholder={config?.configured ? "已保存，输入新值可替换" : "从知乎开放平台个人中心获取"}
          onChange={(event) => setSecret(event.target.value)}
        />
      </div>
      <div className="tool-actions">
        <button type="button" className="tool-btn primary" disabled={busy} onClick={() => void save()}>
          保存知乎密钥
        </button>
        <button type="button" className="tool-btn" disabled={busy} onClick={() => void clear()}>
          清除知乎密钥
        </button>
        <span className="tool-chip">{config?.configured ? "已配置" : "未配置"}</span>
        {quota ? (
          <span className="tool-chip">
            今日剩余 {quota.remaining} / {quota.total} 次
          </span>
        ) : null}
      </div>
      <div className="tool-field">
        <span>实时检索测试</span>
        <input
          type="text"
          value={query}
          placeholder="输入关键词"
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      <button
        type="button"
        className="tool-btn"
        disabled={busy || !config?.configured || quota?.remaining === 0}
        onClick={() => void search()}
      >
        检索知乎
      </button>
      {quota?.remaining === 0 ? (
        <p className="tool-note warn">知乎今日检索额度已用完，明天再试或更换 Access Secret。</p>
      ) : null}
      {notice ? <p className="tool-note">{notice}</p> : null}
      {items.length > 0 ? (
        <ul className="zhihu-results">
          {items.map((item) => (
            <li key={`${item.contentId}-${item.url}`}>
              <button
                type="button"
                className="tool-btn link"
                onClick={() => void openExternal(item.url)}
              >
                {item.title || "无标题"}
              </button>
              <span>
                {item.authorName || "未知作者"}
                {item.authorBadge ? ` · ${item.authorBadge}` : ""}
              </span>
              {item.excerpt ? <p>{item.excerpt}</p> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
