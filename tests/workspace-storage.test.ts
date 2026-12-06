import { describe, expect, it } from "vitest";
import {
  DEFAULT_WORKSPACE_STATE,
  WORKSPACE_STORAGE_KEY,
  filterFeedbackRecords,
  loadWorkspaceState,
  removeFeedbackRecord,
  saveWorkspaceState,
  updateWorkspaceState,
  upsertFeedbackRecord,
  type SavedFeedbackRecord,
  type WorkspaceStorageLike
} from "../src/app/workspaceStorage";
import { createFeedbackStore } from "../src/experience/feedback";
import type { MemoryItem, MemorySnapshot } from "../src/memory";
import type { OnboardingSnapshot } from "../src/onboarding";

function memoryStorage(): WorkspaceStorageLike & {
  readonly data: Map<string, string>;
} {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    }
  };
}

describe("回流记录（反馈文本）", () => {
  const first: SavedFeedbackRecord = {
    id: "c1:f1",
    cardId: "c1",
    cardTitle: "经验一",
    text: "做法：换灯光",
    updatedAt: "2026-12-07T00:00:00.000Z"
  };
  const second: SavedFeedbackRecord = {
    id: "c1:f2",
    cardId: "c1",
    cardTitle: "经验二",
    text: "做法：降低采样",
    updatedAt: "2026-12-07T01:00:00.000Z"
  };

  it("同一记录覆盖写入，新的排在最前", () => {
    let records = upsertFeedbackRecord([], first);
    records = upsertFeedbackRecord(records, second);
    expect(records.map((record) => record.id)).toEqual(["c1:f2", "c1:f1"]);
    records = upsertFeedbackRecord(records, {
      ...first,
      text: "做法：更新",
      updatedAt: "2026-12-07T02:00:00.000Z"
    });
    expect(records).toHaveLength(2);
    expect(records[0]?.text).toBe("做法：更新");
  });

  it("支持按内容查询与删除", () => {
    let records = upsertFeedbackRecord(upsertFeedbackRecord([], first), second);
    expect(filterFeedbackRecords(records, "采样").map((record) => record.id)).toEqual([
      "c1:f2"
    ]);
    expect(filterFeedbackRecords(records, "经验二")).toHaveLength(1);
    expect(filterFeedbackRecords(records, "")).toHaveLength(2);
    records = removeFeedbackRecord(records, "c1:f1");
    expect(records.map((record) => record.id)).toEqual(["c1:f2"]);
  });

  it("保存后重新加载不丢失", () => {
    const storage = memoryStorage();
    saveWorkspaceState(storage, {
      ...DEFAULT_WORKSPACE_STATE,
      feedbacks: [first, second]
    });
    const loaded = loadWorkspaceState(storage);
    expect(loaded.feedbacks.map((record) => record.id)).toEqual(["c1:f1", "c1:f2"]);
  });

  it("旧版本状态迁移后反馈记录为空", () => {
    const storage = memoryStorage();
    const legacy = { ...DEFAULT_WORKSPACE_STATE, version: 5 } as Record<string, unknown>;
    delete legacy.feedbacks;
    storage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(legacy));
    const loaded = loadWorkspaceState(storage);
    expect(loaded.version).toBe(6);
    expect(loaded.feedbacks).toEqual([]);
  });
});

function sampleFeedback() {
  return createFeedbackStore().submit({
    userId: "local-default",
    cardId: "demo-card-1",
    taskStatus: "SUCCEEDED",
    usedCardIds: ["demo-card-1"],
    verification: "TASK_VERIFIED",
    result: "useful",
    environment: "Blender 4.3",
    cost: "约 2 分钟"
  });
}

function sampleMemory(): MemorySnapshot {
  const item: MemoryItem = {
    memoryId: "memory-1",
    factKey: "interest.primary",
    text: "平时折腾：Blender",
    layer: "user",
    scope: { kind: "global" },
    sourceSessionId: "main",
    sourceTaskId: "onboarding:interest",
    keywords: ["blender"],
    createdAt: "2026-12-04T00:00:00.000Z",
    updatedAt: "2026-12-04T00:00:00.000Z",
    confirmedAt: "2026-12-04T00:00:00.000Z",
    version: 1,
    history: []
  };
  return { items: [item], dismissedFingerprints: ["global|practice.demo-card-1"] };
}

function sampleOnboarding(): OnboardingSnapshot {
  return {
    step: "done",
    skipped: false,
    hints: ["跳过也没关系，之后可以随时再问。"],
    startedAt: "2026-12-04T00:00:00.000Z"
  };
}

describe("工作台本地存储", () => {
  it("保存并恢复采纳、实践、草稿、记忆与首启", () => {
    const storage = memoryStorage();
    const feedback = sampleFeedback();
    expect(
      saveWorkspaceState(storage, {
        version: 6,
        adopted: ["demo-card-1"],
        feedback: { version: 2, records: [feedback] },
        drafts: { "demo-card-1": "# 草稿" },
        feedbacks: [],
        legacyDraft: null,
        memory: sampleMemory(),
        onboarding: sampleOnboarding(),
        roundtables: {
          confirmed: ["draft:Blender"],
          favorites: ["draft:Blender"],
          grants: { "draft:Blender": ["read_scene"] }
        }
      })
    ).toBe(true);
    const loaded = loadWorkspaceState(storage);
    expect(loaded.adopted).toEqual(["demo-card-1"]);
    expect(loaded.roundtables.confirmed).toEqual(["draft:Blender"]);
    expect(loaded.roundtables.favorites).toEqual(["draft:Blender"]);
    expect(loaded.feedback.records).toHaveLength(1);
    expect(loaded.drafts["demo-card-1"]).toBe("# 草稿");
    expect(loaded.memory.items).toHaveLength(1);
    expect(loaded.memory.items[0]?.text).toBe("平时折腾：Blender");
    expect(loaded.memory.dismissedFingerprints).toEqual([
      "global|practice.demo-card-1"
    ]);
    expect(loaded.onboarding.step).toBe("done");
    expect(loaded.onboarding.hints).toHaveLength(1);
  });

  it("旧版本数据迁移为采纳为空，保留实践与草稿", () => {
    const storage = memoryStorage();
    const feedback = sampleFeedback();
    storage.setItem(
      "kanshan.workspace.v1",
      JSON.stringify({
        version: 1,
        confirmed: true,
        favorite: true,
        feedback: { version: 1, records: [feedback] },
        draft: "# 旧草稿"
      })
    );
    const loaded = loadWorkspaceState(storage);
    expect(loaded.version).toBe(6);
    expect(loaded.adopted).toEqual([]);
    expect(loaded.feedback.records).toHaveLength(1);
    expect(loaded.legacyDraft).toBe("# 旧草稿");
    expect(loaded.drafts).toEqual({});
    expect(loaded.memory.items).toEqual([]);
    expect(loaded.onboarding.step).toBe("greet");
  });

  it("缺失、损坏或版本不符时回退默认", () => {
    expect(loadWorkspaceState(memoryStorage())).toEqual(DEFAULT_WORKSPACE_STATE);
    const storage = memoryStorage();
    storage.setItem("kanshan.workspace.v1", "{not-json");
    expect(loadWorkspaceState(storage)).toEqual(DEFAULT_WORKSPACE_STATE);
    storage.setItem(
      "kanshan.workspace.v1",
      JSON.stringify({
        version: 7,
        adopted: [],
        feedback: { version: 2, records: [] },
        drafts: {},
        legacyDraft: null,
        memory: sampleMemory(),
        onboarding: sampleOnboarding()
      })
    );
    expect(loadWorkspaceState(storage)).toEqual(DEFAULT_WORKSPACE_STATE);
  });

  it("记忆或首启字段损坏时只回退该字段", () => {
    const storage = memoryStorage();
    const feedback = sampleFeedback();
    storage.setItem(
      "kanshan.workspace.v1",
      JSON.stringify({
        version: 3,
        adopted: ["demo-card-2"],
        feedback: { version: 1, records: [feedback] },
        draft: "# 草稿",
        memory: { items: [{ memoryId: "broken" }], dismissedFingerprints: [] },
        onboarding: { step: "unknown", skipped: false, hints: [], startedAt: null }
      })
    );
    const loaded = loadWorkspaceState(storage);
    expect(loaded.adopted).toEqual(["demo-card-2"]);
    expect(loaded.feedback.records).toHaveLength(1);
    expect(loaded.legacyDraft).toBe("# 草稿");
    expect(loaded.drafts).toEqual({});
    expect(loaded.memory).toEqual(DEFAULT_WORKSPACE_STATE.memory);
    expect(loaded.onboarding).toEqual(DEFAULT_WORKSPACE_STATE.onboarding);
  });

  it("更新保留未修改字段", () => {
    const storage = memoryStorage();
    saveWorkspaceState(storage, {
      ...DEFAULT_WORKSPACE_STATE,
      adopted: ["demo-card-2"]
    });
    expect(
      updateWorkspaceState(storage, { drafts: { "demo-card-2": "只更新草稿" } })
    ).toBe(true);
    const loaded = loadWorkspaceState(storage);
    expect(loaded.adopted).toEqual(["demo-card-2"]);
    expect(loaded.drafts["demo-card-2"]).toBe("只更新草稿");
  });

  it("写入失败时返回 false，不抛出", () => {
    const storage: WorkspaceStorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new Error("quota");
      }
    };
    expect(saveWorkspaceState(storage, DEFAULT_WORKSPACE_STATE)).toBe(false);
  });
});
