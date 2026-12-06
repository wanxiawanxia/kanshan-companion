import { describe, expect, it } from "vitest";
import {
  createFeedbackStore,
  parseFeedbackSnapshot,
  renderFeedbackText,
  type FeedbackCard,
  type PracticeSubmission
} from "../src/experience/feedback";

const card: FeedbackCard = {
  cardId: "card-axis",
  claim: "先复制再沿轴移动",
  conditions: ["Blender 4.x"],
  authorDisplay: "@答主",
  sourceUrl: "https://www.zhihu.com/question/123/answer/456"
};

function submission(overrides: Partial<PracticeSubmission> = {}): PracticeSubmission {
  return {
    userId: "user-1",
    cardId: "card-axis",
    taskStatus: "SUCCEEDED",
    usedCardIds: ["card-axis"],
    verification: "TASK_VERIFIED",
    result: "useful",
    environment: "Blender 4.3",
    cost: "约 2 分钟",
    ...overrides
  };
}

describe("T13a 实践反馈", () => {
  it("未成功使用经验卡时拒绝提交", () => {
    const store = createFeedbackStore();
    expect(() =>
      store.submit(submission({ taskStatus: "FAILED" }))
    ).toThrowError(expect.objectContaining({ code: "NOT_PRACTICED" }));
    expect(() =>
      store.submit(submission({ usedCardIds: ["other-card"] }))
    ).toThrowError(expect.objectContaining({ code: "NOT_PRACTICED" }));
    expect(() =>
      store.submit(submission({ result: "great" as PracticeSubmission["result"] }))
    ).toThrowError(expect.objectContaining({ code: "INVALID_RESULT" }));
  });

  it("环境与成本可跳过且不代填", () => {
    const store = createFeedbackStore();
    const feedback = store.submit(
      submission({ environment: null, cost: null })
    );
    expect(feedback.environment).toBeNull();
    expect(feedback.cost).toBeNull();
  });

  it("同一用户同一卡保留多次实践，最新在前", () => {
    const store = createFeedbackStore();
    const first = store.submit(submission());
    const updated = store.submit(
      submission({ result: "partial", environment: "Blender 4.2" })
    );
    expect(store.listByCard("card-axis")).toHaveLength(2);
    expect(store.listByCard("card-axis")[0]).toEqual(updated);
    expect(store.listByCard("card-axis")[1]).toEqual(first);
    expect(updated.result).toBe("partial");
  });

  it("按记录标识删除，不影响同卡其他记录", () => {
    const store = createFeedbackStore();
    const first = store.submit(submission({ environment: "第一次" }));
    const second = store.submit(submission({ environment: "第二次" }));
    expect(store.remove(first.feedbackId)).toBe(true);
    const remaining = store.listByCard("card-axis");
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.feedbackId).toBe(second.feedbackId);
    expect(store.remove("missing")).toBe(false);
  });

  it("不同用户分别计数", () => {
    const store = createFeedbackStore();
    store.submit(submission());
    store.submit(submission({ userId: "user-2", result: "not_useful" }));
    expect(store.listByCard("card-axis")).toHaveLength(2);
  });

  it("少于 5 条只给总数与分组，不显示比例", () => {
    const store = createFeedbackStore();
    store.submit(submission({ userId: "u1", environment: "Blender 4.2" }));
    store.submit(submission({ userId: "u2", environment: "Blender 4.2" }));
    store.submit(
      submission({ userId: "u3", environment: "Blender 4.3", result: "not_useful" })
    );
    store.submit(
      submission({ userId: "u4", environment: "Blender 4.3", result: "not_useful" })
    );

    const summary = store.summary("card-axis");
    expect(summary.total).toBe(4);
    expect(summary.percentage).toBeUndefined();
    expect(summary.byEnvironment.map((group) => group.environment)).toEqual(
      expect.arrayContaining(["Blender 4.2", "Blender 4.3"])
    );
    expect(summary.failureFocus).toBe("Blender 4.3");
  });

  it("实践快照恢复后继续追加记录", () => {
    const store = createFeedbackStore();
    store.submit(submission());
    const restored = createFeedbackStore({ snapshot: store.snapshot() });
    expect(restored.listByCard("card-axis")).toHaveLength(1);
    restored.submit(submission({ result: "partial" }));
    expect(restored.listByCard("card-axis")).toHaveLength(2);
    expect(restored.listByCard("card-axis")[0]?.result).toBe("partial");
  });

  it("损坏或版本不符的快照被拒绝，旧记录迁移为用户自报", () => {
    expect(parseFeedbackSnapshot({ version: 3, records: [] })).toBeNull();
    expect(parseFeedbackSnapshot({ version: 1, records: [{ cardId: 1 }] })).toBeNull();
    expect(
      parseFeedbackSnapshot({ version: 2, records: [{ feedbackId: "f1" }] })
    ).toBeNull();
    expect(parseFeedbackSnapshot({ version: 1, records: [] })).toEqual({
      version: 2,
      records: []
    });
  });

  it("反馈文本含出处、结果与免责声明，默认不含项目笔记", () => {
    const feedback = createFeedbackStore().submit(submission());
    const text = renderFeedbackText(feedback, card);
    expect(text).toContain("先复制再沿轴移动");
    expect(text).toContain("@答主");
    expect(text).toContain(card.sourceUrl);
    expect(text).toContain("有用");
    expect(text).toContain("Blender 4.3");
    expect(text).toContain("约 2 分钟");
    expect(text).toContain("看山整理，请核对后发布");
    expect(text).not.toContain("我的笔记");
  });
});
