import { describe, expect, it } from "vitest";

import {
  parseZhihuConfig,
  parseZhihuItems,
  parseZhihuQuota
} from "../src/zhihu/api";

describe("知乎实时接口解析", () => {
  it("parses config flags", () => {
    expect(parseZhihuConfig({ configured: true, keyringAvailable: true })).toEqual({
      configured: true,
      keyringAvailable: true
    });
    expect(parseZhihuConfig({ configured: "yes" })).toBeNull();
  });

  it("maps official PascalCase items and drops unsafe urls", () => {
    const items = parseZhihuItems([
      {
        Title: "问题",
        ContentType: "Answer",
        ContentID: "1",
        Url: "https://www.zhihu.com/question/1/answer/1",
        ContentText: "摘要",
        AuthorName: "作者",
        AuthorBadgeText: "认证"
      },
      { Title: "bad", Url: "javascript:alert(1)" },
      { Title: "nested", Url: "https://www.http://bilibili.com/video/1" },
      { Title: "external", Url: "https://example.com/post" }
    ]);
    expect(items).toHaveLength(1);
    expect(items[0]?.title).toBe("问题");
    expect(items[0]?.authorName).toBe("作者");
  });

  it("rejects non-array payload", () => {
    expect(() => parseZhihuItems({ Items: [] })).toThrow("知乎返回格式无效");
  });

  it("parses quota view", () => {
    expect(
      parseZhihuQuota({ apiId: "zhihu_search", name: "搜索", total: 10, used: 7, remaining: 3 })
    ).toEqual({
      apiId: "zhihu_search",
      name: "搜索",
      total: 10,
      used: 7,
      remaining: 3
    });
    expect(parseZhihuQuota(null)).toBeNull();
  });
});
