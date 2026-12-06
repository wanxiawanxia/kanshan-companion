import { describe, expect, it } from "vitest";

import { buildToolItems, reconcileSelectedId } from "../src/app/toolState";
import { createDemoWorkspace } from "../src/app/workspace";
import {
  loadWorkspaceState,
  type WorkspaceStorageLike
} from "../src/app/workspaceStorage";
import { createFeedbackStore } from "../src/experience/feedback";
import type { MemorySnapshot } from "../src/memory";

const SOURCE_IDS = ["3148165080784057334", "-5950738871937682736", "-3888765329575970659"];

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

function oldMemory(): MemorySnapshot {
  return {
    items: [
      {
        memoryId: "memory-1",
        factKey: "practice.demo-card-1",
        text: "「旧经验」试过：有用",
        layer: "method",
        scope: { kind: "global" },
        sourceSessionId: "main",
        sourceTaskId: "practice:demo-card-1",
        keywords: ["blender"],
        createdAt: "2026-12-04T00:00:00.000Z",
        updatedAt: "2026-12-04T00:00:00.000Z",
        confirmedAt: "2026-12-04T00:00:00.000Z",
        version: 1,
        history: []
      }
    ],
    dismissedFingerprints: ["global|practice.demo-card-1"]
  };
}

describe("baseline state identity", () => {
  it("uses stable source ids instead of list positions and keeps them after reorder", async () => {
    const workspace = await createDemoWorkspace();
    const original = buildToolItems(workspace);
    expect(original.map((item) => item.id)).toEqual(SOURCE_IDS);

    const reordered = {
      ...workspace,
      experiences: [...workspace.experiences].reverse()
    };
    const reorderedItems = buildToolItems(reordered);
    for (const item of original) {
      const moved = reorderedItems.find(
        (candidate) => candidate.card.source.answer_ref === item.card.source.answer_ref
      );
      expect(moved?.id).toBe(item.id);
    }
  });

  it("reconciles a selected id when the current list no longer contains it", async () => {
    const workspace = await createDemoWorkspace();
    const items = buildToolItems(workspace);
    expect(reconcileSelectedId(items, items[1]!.id)).toBe(items[1]!.id);
    expect(reconcileSelectedId(items, "old-hidden-id")).toBe(items[0]!.id);
    expect(reconcileSelectedId([], "old-hidden-id")).toBeNull();
  });

  it("keeps separate editable drafts for each source", async () => {
    const { draftForCard, setCardDraft } = await import("../src/app/drafts");
    const withA = setCardDraft({}, "source-a", "草稿 A");
    const withB = setCardDraft(withA, "source-b", "草稿 B");
    expect(draftForCard(withB, "source-a")).toBe("草稿 A");
    expect(draftForCard(withB, "source-b")).toBe("草稿 B");
    expect(draftForCard(withB, "source-missing")).toBeNull();
  });

  it("requires explicit attestation and records user-reported practice truthfully", () => {
    const store = createFeedbackStore();
    const submission = {
      userId: "local-default",
      cardId: "source-a",
      taskStatus: "SUCCEEDED" as const,
      usedCardIds: ["source-a"],
      verification: "USER_ATTESTED" as const,
      result: "useful" as const,
      environment: null,
      cost: null
    };
    expect(() => store.submit({ ...submission, attested: false })).toThrowError(
      expect.objectContaining({ code: "NOT_PRACTICED" })
    );
    const record = store.submit({ ...submission, attested: true });
    expect(record.verification).toBe("USER_ATTESTED");
  });

  it("turns a workspace load failure into a retryable error state", async () => {
    const { tryLoadWorkspace } = await import("../src/app/workspace");
    const failed = await tryLoadWorkspace(() => Promise.reject(new Error("boom")));
    expect(failed).toEqual({ ok: false });
    const workspace = await createDemoWorkspace();
    const loaded = await tryLoadWorkspace(() => Promise.resolve(workspace));
    expect(loaded.ok).toBe(true);
  });

  it("migrates old position ids and preserves an unassociated legacy draft", () => {
    const storage = memoryStorage();
    const feedback = createFeedbackStore().submit({
      userId: "local-default",
      cardId: "demo-card-1",
      taskStatus: "SUCCEEDED",
      usedCardIds: ["demo-card-1"],
      verification: "TASK_VERIFIED",
      result: "useful",
      environment: null,
      cost: null
    });
    storage.setItem(
      "kanshan.workspace.v1",
      JSON.stringify({
        version: 3,
        adopted: ["demo-card-1"],
        feedback: { version: 1, records: [feedback] },
        draft: "# 无法确认归属的旧草稿",
        memory: oldMemory()
      })
    );

    const loaded = loadWorkspaceState(storage, { legacyCardIds: SOURCE_IDS });
    const stableId = SOURCE_IDS[0]!;
    expect(loaded.version).toBe(4);
    expect(loaded.adopted).toEqual([stableId]);
    expect(loaded.feedback.records[0]?.cardId).toBe(stableId);
    expect(loaded.memory.items[0]?.factKey).toBe(`practice.${stableId}`);
    expect(loaded.memory.items[0]?.sourceTaskId).toBe(`practice:${stableId}`);
    expect(loaded.memory.dismissedFingerprints).toContain(
      `global|practice.${stableId}`
    );
    expect(loaded.legacyDraft).toBe("# 无法确认归属的旧草稿");
    expect(loaded.drafts).toEqual({});
  });
});
