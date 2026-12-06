import { describe, expect, it } from "vitest";

import { buildFeedbackText } from "../src/app/feedbackText";
import { buildToolItems } from "../src/app/toolState";
import { createDemoWorkspace } from "../src/app/workspace";
import type { PracticeFeedback } from "../src/experience/feedback";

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

describe("实践反馈文本", () => {
  it("包含做法、结果、条件、环境、成本、作者与原文链接", async () => {
    const workspace = await createDemoWorkspace();
    const item = buildToolItems(workspace)[0];
    if (!item) throw new Error("item missing");

    const text = buildFeedbackText(record(), item);
    expect(text).not.toBeNull();
    expect(text).toContain(`做法：${item.card.claim}`);
    expect(text).toContain("结果：有用");
    expect(text).toContain("条件：条件未说明");
    expect(text).toContain("环境：Blender 4.3");
    expect(text).toContain("成本：约 2 分钟");
    expect(text).toContain("作者：");
    expect(text).toContain(`原文：${item.view.canonicalUrl}`);
    expect(text).toContain("看山整理，请核对后发布");
  });

  it("环境与成本缺失时不代填", async () => {
    const workspace = await createDemoWorkspace();
    const item = buildToolItems(workspace)[0];
    if (!item) throw new Error("item missing");

    const text = buildFeedbackText(
      record({ environment: null, cost: null }),
      item
    );
    expect(text).toContain("环境：未注明版本");
    expect(text).toContain("成本：未注明");
  });

  it("失败结果如实写入", async () => {
    const workspace = await createDemoWorkspace();
    const item = buildToolItems(workspace)[0];
    if (!item) throw new Error("item missing");

    expect(buildFeedbackText(record({ result: "not_useful" }), item)).toContain(
      "结果：没有解决问题"
    );
  });

  it("缺少原文链接时不生成文本", async () => {
    const workspace = await createDemoWorkspace();
    const item = buildToolItems(workspace)[0];
    if (!item) throw new Error("item missing");

    const withoutUrl = { ...item, view: { ...item.view, canonicalUrl: null } };
    expect(buildFeedbackText(record(), withoutUrl)).toBeNull();
  });

  it("不写入任何自动发布或已回应表述", async () => {
    const workspace = await createDemoWorkspace();
    const item = buildToolItems(workspace)[0];
    if (!item) throw new Error("item missing");

    const text = buildFeedbackText(record(), item) ?? "";
    expect(text).not.toMatch(/已发布|已回应|已评论/);
  });
});
