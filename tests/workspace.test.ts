import { describe, expect, it } from "vitest";
import {
  buildDemoDetail,
  createDemoWorkspace,
  liveSearchNotice,
  sampleQuestion
} from "../src/app/workspace";

describe("T12 工作台演示数据", () => {
  it("实时检索成功后给出可核对条数的提示", () => {
    expect(liveSearchNotice(3)).toBe("已用知乎实时结果更新工作台：3 条经验");
    expect(liveSearchNotice(0)).toContain("0 条经验");
  });
  it("用三条真实快照生成一张标明草稿的圆桌", async () => {
    const workspace = await createDemoWorkspace();
    expect(workspace.table.draft).toBe(true);
    expect(workspace.table.seats).toHaveLength(3);
    expect(workspace.store.contentKind(workspace.table.id)).toBe("draft");
    const detail = buildDemoDetail(workspace);
    expect(detail?.firstScreen.summary).toContain("3 位答主");
    expect(detail?.firstScreen.draftLabel).toBe("AI 起草，未经桌主确认");
  });

  it("来源全部标记为快照，不伪装实时", async () => {
    const workspace = await createDemoWorkspace();
    const sources = workspace.table.seats.flatMap((seat) =>
      seat.cards.map((card) => card.source)
    );
    expect(sources.every((source) => source.mode === "snapshot")).toBe(true);
    expect(sources.every((source) => source.fetched_at === "2026-12-01T10:30:00Z")).toBe(
      true
    );
  });

  it("确认前不可收藏；确认后可收藏，空能力启用不授予权限", async () => {
    const workspace = await createDemoWorkspace();
    expect(workspace.store.favorite(workspace.table.id)).toBe(false);
    expect(workspace.store.confirm(workspace.table.id)).toBe(true);
    expect(workspace.store.favorite(workspace.table.id)).toBe(true);
    const enabled = workspace.store.enable(workspace.table.id, []);
    expect(enabled.ok).toBe(true);
    if (enabled.ok) {
      expect(enabled.granted).toEqual([]);
    }
    expect(workspace.table.capabilities.tools).toEqual([]);
    expect(workspace.table.capabilities.permissions).toEqual([]);
  });

  it("经验卡保留答主、来源模式与可回溯原文", async () => {
    const workspace = await createDemoWorkspace();
    expect(workspace.experiences).toHaveLength(3);
    for (const card of workspace.experiences) {
      expect(card.mode).toBe("snapshot");
      expect(card.author.kind).toBe("known");
      expect(card.canOpenOriginal).toBe(true);
      expect(card.suggestion).toBeNull();
    }
  });

  it("示例问题锚定真实桌标题，不携带答案", async () => {
    const workspace = await createDemoWorkspace();
    const question = sampleQuestion(workspace);
    expect(question).toContain("沿轴复制");
    expect(question).not.toContain("答案");
  });
});
