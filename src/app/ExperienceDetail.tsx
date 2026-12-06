import { useState } from "react";

import type { Roundtable } from "../data/schema";
import { openExternal } from "../shell/shellApi";
import { Avatar } from "./common";
import {
  authorName,
  conditionsLabel,
  itemTitle,
  modeLabel,
  stalenessLabel,
  timeLabel,
  type ToolItem
} from "./toolState";

interface ExperienceDetailProps {
  readonly item: ToolItem | null;
  readonly table: Roundtable | null;
  readonly adopted: boolean;
  readonly practiced: boolean;
  readonly tableConfirmed: boolean;
  readonly tableFavorite: boolean;
  readonly grantedCapabilities: readonly string[];
  readonly onEnableCapabilities: (capabilities: readonly string[]) => boolean;
  readonly onDisableCapabilities: () => boolean;
  readonly onToggleAdopt: () => void;
  readonly onConfirmTable: () => boolean;
  readonly onToggleFavorite: () => boolean;
  readonly onGoPractice: () => void;
  readonly onGoReturn: () => void;
}

export function ExperienceDetail({
  item,
  table,
  adopted,
  practiced,
  tableConfirmed,
  tableFavorite,
  grantedCapabilities,
  onEnableCapabilities,
  onDisableCapabilities,
  onToggleAdopt,
  onConfirmTable,
  onToggleFavorite,
  onGoPractice,
  onGoReturn
}: ExperienceDetailProps) {
  const [expanded, setExpanded] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  if (!item) {
    return (
      <section className="tool-detail" aria-label="经验详情">
        <p className="tool-empty">从左侧选择一条经验</p>
      </section>
    );
  }

  const { view, seat } = item;
  const text = view.original.text ?? view.overview.text ?? "概述";

  const open = async () => {
    if (!view.canonicalUrl) {
      setNotice("原文链接不可用");
      return;
    }
    const ok = await openExternal(view.canonicalUrl);
    setNotice(ok ? null : "没能打开原文");
  };

  return (
    <section className="tool-detail" aria-label="经验详情">
      <header className="tool-detail-head">
        <Avatar name={authorName(view)} />
        <div className="tool-detail-title">
          <h1 className="tool-detail-heading">
            {view.title?.trim() || itemTitle(item)}
          </h1>
          <div className="tool-detail-byline">
            <span className="tool-author">{authorName(view)}</span>
            <span className="tool-meta">
              {timeLabel(view)} · {seat.applies_to.versions ?? conditionsLabel(view)}
            </span>
          </div>
        </div>
      </header>

      <div className="tool-detail-tags">
        <span className="tool-tag">{modeLabel(view)}</span>
        {table ? (
          <span className="tool-tag">{tableConfirmed ? "已确认圆桌" : "草稿圆桌"}</span>
        ) : null}
        {seat.author?.verified === true ? null : (
          <span className="tool-tag warn">未取得本人确认</span>
        )}
      </div>

      <div className="tool-action-bar">
        <div className="tool-actions">
          <button
            type="button"
            className={`tool-btn ${adopted ? "" : "primary"}`}
            onClick={onToggleAdopt}
          >
            {adopted ? "取消采纳" : "采纳"}
          </button>
          {table && !tableConfirmed ? (
            <button
              type="button"
              className="tool-btn"
              onClick={() =>
                setNotice(
                  onConfirmTable()
                    ? "圆桌已确认"
                    : "至少需要 3 条可核验来源才能确认"
                )
              }
            >
              确认圆桌
            </button>
          ) : null}
          {table && tableConfirmed ? (
            <button
              type="button"
              className="tool-btn"
              onClick={() => setNotice(onToggleFavorite() ? "收藏状态已更新" : "收藏失败")}
            >
              {tableFavorite ? "取消收藏" : "收藏"}
            </button>
          ) : null}
          <button type="button" className="tool-btn" onClick={onGoPractice}>
            我试过
          </button>
          <span className="tool-action-divider" aria-hidden="true" />
          <button
            type="button"
            className="tool-btn quiet"
            onClick={onGoReturn}
            disabled={!practiced}
          >
            写经验
          </button>
          <button type="button" className="tool-btn quiet" onClick={onGoReturn}>
            生成反馈文本
          </button>
          {view.canonicalUrl ? (
            <button
              type="button"
              className="tool-btn link"
              onClick={() => void open()}
              aria-label="打开原文"
            >
              打开原文
            </button>
          ) : (
            <span className="tool-note">原文链接不可用</span>
          )}
        </div>
      </div>

      <blockquote className={`tool-quote ${expanded ? "expanded" : "collapsed"}`}>
        {text}
      </blockquote>
      {text.length > 520 ? (
        <button
          type="button"
          className="tool-link tool-quote-toggle"
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? "收起全文" : "展开全文"}
        </button>
      ) : null}
      {view.original.isOverview ? <p className="tool-note">概述</p> : null}
      {stalenessLabel(view) ? (
        <p className="tool-note warn">{stalenessLabel(view)}</p>
      ) : null}
      {view.selectionReason ? (
        <p className="tool-note">入选理由：{view.selectionReason}</p>
      ) : null}

      {table && tableConfirmed ? (
        <div className="tool-block">
          <h3>可执行能力</h3>
          {table.capabilities.tools.length === 0 ? (
            <p className="tool-note">
              本桌未声明可执行能力；启用 MCP 服务并重新生成实时圆桌后再试。
            </p>
          ) : (
            <>
              <ul>
                {table.capabilities.tools.map((capability) => (
                  <li key={capability}>{capability}</li>
                ))}
              </ul>
              <p className="tool-note">
                已启用 {grantedCapabilities.length} /{" "}
                {table.capabilities.tools.length} 项。授权只记录在本桌，不会自动执行工具。
              </p>
              <div className="tool-actions">
                <button
                  type="button"
                  className="tool-btn"
                  onClick={() =>
                    setNotice(
                      onEnableCapabilities(table.capabilities.tools)
                        ? "本桌能力已启用"
                        : "能力启用失败"
                    )
                  }
                >
                  启用全部能力
                </button>
                <button
                  type="button"
                  className="tool-btn"
                  onClick={() =>
                    setNotice(
                      onDisableCapabilities() ? "本桌能力已停用" : "停用失败"
                    )
                  }
                >
                  停用全部
                </button>
              </div>
            </>
          )}
        </div>
      ) : null}

      {table && table.consensus.length > 0 ? (
        <div className="tool-block">
          <h3>共识</h3>
          {table.consensus.map((entry) => (
            <p key={entry.statement}>
              {entry.statement} · {new Set(entry.supported_by).size} 席支持
            </p>
          ))}
        </div>
      ) : null}

      {table && table.disagreements.length > 0 ? (
        <div className="tool-block">
          <h3>分歧</h3>
          {table.disagreements.map((entry) => (
            <div key={entry.question}>
              <p>{entry.question}</p>
              <ul>
                {entry.positions.map((position) => (
                  <li key={position.seat_id}>
                    {position.stance} · {position.condition}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : table ? (
        <div className="tool-block">
          <h3>分歧</h3>
          <p>这桌暂无分歧</p>
        </div>
      ) : null}

      {notice ? (
        <p className="tool-note" role="status">
          {notice}
        </p>
      ) : null}
    </section>
  );
}
