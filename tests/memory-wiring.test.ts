import { describe, expect, it } from "vitest";

import { interestFact, practiceFact } from "../src/app/memoryFacts";
import {
  buildMemoryContext,
  layerLabel,
  mergeContext,
  scopeLabel
} from "../src/app/memoryRecall";
import { buildToolItems, itemTitle } from "../src/app/toolState";
import { createDemoWorkspace } from "../src/app/workspace";
import type { PracticeFeedback } from "../src/experience/feedback";
import { createMemoryStore } from "../src/memory";

const FACT_KEY = /^[a-z0-9][a-z0-9._-]{0,63}$/i;

function record(overrides: Partial<PracticeFeedback> = {}): PracticeFeedback {
  return {
    feedbackId: "feedback-1",
    userId: "local-default",
    cardId: "demo-card-1",
    result: "useful",
    environment: "Blender 4.3",
    cost: "约 2 分钟",
    note: null,
    cardTitle: null,
    conditions: [],
    submittedAt: "2026-12-04T00:00:00.000Z",
    verification: "USER_ATTESTED",
    ...overrides
  };
}

describe("记忆事实来源", () => {
  it("首启兴趣生成全局用户画像事实", () => {
    const fact = interestFact("Blender");
    expect(fact).not.toBeNull();
    expect(fact?.factKey).toMatch(FACT_KEY);
    expect(fact?.factKey).toBe("interest.primary");
    expect(fact?.layer).toBe("user");
    expect(fact?.scope).toEqual({ kind: "global" });
    expect(fact?.sourceSessionId).toBe("main");
    expect(fact?.sourceTaskId).toBe("onboarding:interest");
    expect(fact?.text).toBe("平时折腾：Blender");
    expect(fact?.keywords).toContain("blender");

    const store = createMemoryStore();
    expect(() => {
      if (fact) store.propose(fact);
    }).not.toThrow();
  });

  it("兴趣为空、含敏感内容或超长时不生成候选", () => {
    expect(interestFact("   ")).toBeNull();
    expect(interestFact("密钥 sk-live-abcdefghijklmnop")).toBeNull();
    expect(interestFact("折腾".repeat(70))).toBeNull();
  });

  it("实践记录生成方法层事实并带上标题与结果", async () => {
    const workspace = await createDemoWorkspace();
    const item = buildToolItems(workspace)[0];
    if (!item) throw new Error("item missing");

    const fact = practiceFact(record(), item);
    expect(fact?.factKey).toBe("practice.demo-card-1");
    expect(fact?.factKey).toMatch(FACT_KEY);
    expect(fact?.layer).toBe("method");
    expect(fact?.scope).toEqual({ kind: "global" });
    expect(fact?.sourceTaskId).toBe("practice:demo-card-1");
    expect(fact?.text).toContain(itemTitle(item));
    expect(fact?.text).toContain("有用");
    expect(fact?.text).toContain("Blender 4.3");
    const keywords = fact?.keywords ?? [];
    expect(keywords.length).toBeGreaterThan(0);
    expect(keywords.length).toBeLessThanOrEqual(8);
    for (const keyword of keywords) {
      expect(keyword.length).toBeLessThanOrEqual(24);
    }
  });

  it("实践事实不截断原文，敏感或超长环境直接放弃", async () => {
    const workspace = await createDemoWorkspace();
    const item = buildToolItems(workspace)[0];
    if (!item) throw new Error("item missing");

    expect(practiceFact(record({ result: "not_useful" }), item)?.text).toContain(
      "没解决"
    );
    expect(practiceFact(record({ environment: null }), item)?.text).not.toContain(
      "（"
    );
    expect(practiceFact(record({ environment: "密码 abc" }), item)).toBeNull();
    expect(practiceFact(record({ environment: "x".repeat(130) }), item)).toBeNull();
  });
});

describe("召回上下文", () => {
  it("未确认候选不进入上下文，确认后依据可见", () => {
    const store = createMemoryStore();
    const fact = interestFact("Blender");
    if (!fact) throw new Error("fact missing");
    const candidate = store.propose(fact);
    if (!candidate) throw new Error("candidate missing");

    expect(
      buildMemoryContext(store.recall({ query: "blender", sessionId: "main" }))
    ).toBe("");

    store.confirm(candidate.candidateId);
    const context = buildMemoryContext(
      store.recall({ query: "blender", sessionId: "main" })
    );
    expect(context).toContain("平时折腾：Blender");
    expect(context).toContain("作用范围：全局");
    expect(context).toContain("来源会话：main");
    expect(context).toContain("确认时间：");
  });

  it("召回至多 5 条", () => {
    const store = createMemoryStore();
    for (let index = 0; index < 7; index += 1) {
      const fact = interestFact(`Blender ${index}`);
      if (!fact) throw new Error("fact missing");
      const candidate = store.propose({ ...fact, factKey: `interest.${index}` });
      if (candidate) store.confirm(candidate.candidateId);
    }
    const hits = store.recall({ query: "blender", sessionId: "main" });
    expect(hits).toHaveLength(5);
    expect(buildMemoryContext(hits).split("\n")).toHaveLength(6);
  });

  it("记忆为空时不改动经验上下文", () => {
    expect(mergeContext("经验", "")).toBe("经验");
    expect(mergeContext("经验", "记忆")).toBe("经验\n\n记忆");
  });

  it("依据上下文与经验上下文拼接后两段都在", () => {
    const store = createMemoryStore();
    const fact = interestFact("Blender");
    if (!fact) throw new Error("fact missing");
    const candidate = store.propose(fact);
    if (!candidate) throw new Error("candidate missing");
    store.confirm(candidate.candidateId);

    const hits = store.recall({ query: "blender", sessionId: "main" });
    const merged = mergeContext("答主：某人", buildMemoryContext(hits));
    expect(merged).toContain("答主：某人");
    expect(merged).toContain("平时折腾：Blender");
    expect(merged.indexOf("答主：某人")).toBeLessThan(
      merged.indexOf("平时折腾：Blender")
    );
  });

  it("作用域与层的展示文案", () => {
    expect(scopeLabel({ kind: "global" })).toBe("全局");
    expect(scopeLabel({ kind: "project", projectId: "p1" })).toBe("项目 p1");
    expect(scopeLabel({ kind: "module", ownerModule: "m1" })).toBe("模块 m1");
    expect(layerLabel("user")).toBe("用户画像");
    expect(layerLabel("project")).toBe("项目约定");
    expect(layerLabel("method")).toBe("做法经验");
  });
});
