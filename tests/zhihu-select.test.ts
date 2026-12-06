import { describe, expect, it } from "vitest";

import type { ZhihuItem } from "../src/zhihu/api";
import { selectZhihuItems } from "../src/zhihu/select";

function item(overrides: Partial<ZhihuItem>): ZhihuItem {
  return {
    title: "Blender 快捷键",
    contentType: "Answer",
    contentId: crypto.randomUUID(),
    url: "https://www.zhihu.com/question/1/answer/1",
    excerpt: "Blender 常用快捷键",
    authorName: "作者",
    authorBadge: "",
    voteUpCount: 0,
    commentCount: 0,
    authorityLevel: 1,
    editTime: Math.floor(Date.now() / 1000),
    rankingScore: 0,
    ...overrides
  };
}

describe("知乎经验选取", () => {
  it("ranks relevant, authoritative and recent results higher", () => {
    const selected = selectZhihuItems(
      [
        item({ contentId: "low", title: "其他软件", excerpt: "", voteUpCount: 0 }),
        item({
          contentId: "high",
          authorityLevel: 4,
          voteUpCount: 500,
          commentCount: 30,
          rankingScore: 2
        })
      ],
      "Blender 快捷键"
    );
    expect(selected[0]?.item.contentId).toBe("high");
    expect(selected[0]?.reason).toContain("相关");
  });

  it("limits the same author to two selected results", () => {
    const selected = selectZhihuItems(
      [
        item({ contentId: "a1", authorName: "同一人" }),
        item({ contentId: "a2", authorName: "同一人" }),
        item({ contentId: "a3", authorName: "同一人" }),
        item({ contentId: "b1", authorName: "另一人" })
      ],
      "Blender"
    );
    expect(selected.filter((entry) => entry.item.authorName === "同一人")).toHaveLength(2);
    expect(selected).toHaveLength(3);
  });
});
