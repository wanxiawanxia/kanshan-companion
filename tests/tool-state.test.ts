import { describe, expect, it } from "vitest";

import {
  authorName,
  buildToolItems,
  conditionsLabel,
  deriveStage,
  filterItems,
  itemTitle,
  matchesQuery,
  modeLabel,
  stalenessLabel,
  timeLabel
} from "../src/app/toolState";
import { createDemoWorkspace } from "../src/app/workspace";

describe("单页工具状态", () => {
  it("从快照圆桌构建三条可核验经验", async () => {
    const workspace = await createDemoWorkspace();
    const items = buildToolItems(workspace);
    expect(items).toHaveLength(3);
    expect(items.map((item) => item.id)).toEqual([
      "3148165080784057334",
      "-5950738871937682736",
      "-3888765329575970659"
    ]);
    for (const item of items) {
      expect(item.view.mode).toBe("snapshot");
      expect(item.view.canOpenOriginal).toBe(true);
      expect(item.card.source.answer_ref).toBe(item.view.canonicalUrl);
      expect(modeLabel(item.view)).toBe("快照");
      expect(authorName(item.view).length).toBeGreaterThan(0);
      expect(timeLabel(item.view).length).toBeGreaterThan(0);
      expect(conditionsLabel(item.view)).toBe("条件未说明");
      expect(stalenessLabel(item.view)).toBe("版本影响未知（未标注适用版本）");
      expect(itemTitle(item).length).toBeGreaterThan(0);
    }
  });

  it("列表标题取来源标题，缺失时回退摘录首行", async () => {
    const workspace = await createDemoWorkspace();
    const items = buildToolItems(workspace);
    expect(items.map((item) => itemTitle(item))).toEqual([
      "blender快捷键|复制你只知道有shift+d吗?",
      "64球三维结构推导生命之花二维图案",
      "Blender快捷键"
    ]);
    const withoutTitle = {
      ...items[2]!,
      view: { ...items[2]!.view, title: null }
    };
    expect(itemTitle(withoutTitle)).toBe("常用键：");
  });

  it("按关键词匹配经验", async () => {
    const workspace = await createDemoWorkspace();
    const items = buildToolItems(workspace);
    expect(matchesQuery(items[0]!, "复制")).toBe(true);
    expect(matchesQuery(items[0]!, "祈秋玺")).toBe(true);
    expect(matchesQuery(items[0]!, "完全不存在的词")).toBe(false);
    expect(matchesQuery(items[0]!, "  ")).toBe(true);
  });

  it("筛选已采纳与已实践", async () => {
    const workspace = await createDemoWorkspace();
    const items = buildToolItems(workspace);
    expect(filterItems(items, "all", [], [])).toHaveLength(3);
    expect(filterItems(items, "adopted", [items[1]!.id], [])).toHaveLength(1);
    expect(filterItems(items, "practiced", [], [items[2]!.id])).toHaveLength(1);
    expect(filterItems(items, "adopted", [], [])).toHaveLength(0);
  });

  it("闭环阶段按采纳、实践、草稿推进", () => {
    expect(deriveStage({ adopted: [], practiced: [], hasDraft: false })).toBe("ask");
    expect(
      deriveStage({ adopted: ["demo-card-1"], practiced: [], hasDraft: false })
    ).toBe("experience");
    expect(
      deriveStage({
        adopted: ["demo-card-1"],
        practiced: ["demo-card-1"],
        hasDraft: false
      })
    ).toBe("practice");
    expect(
      deriveStage({
        adopted: ["demo-card-1"],
        practiced: ["demo-card-1"],
        hasDraft: true
      })
    ).toBe("return");
  });
});
