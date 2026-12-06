import demoSnapshot from "../data/demo-snapshot.json";
import { createZhihuSource } from "../adapters/zhihu";
import { toZhihuAnswerRef, type RawZhihuItem } from "../adapters/zhihu/raw";
import type { ZhihuAnswerRef } from "../adapters/zhihu/mapping";
import { buildTable } from "../core/build-table";
import type { Roundtable } from "../data/schema";
import { buildExperienceCard, type ExperienceCardView } from "../experience";
import { buildRoundtableDetail, type RoundtableDetail } from "../roundtable/detail";
import { createRoundtableStore, type RoundtableStore } from "../roundtable/store";

export interface DemoWorkspace {
  readonly store: RoundtableStore;
  readonly table: Roundtable;
  readonly experiences: readonly ExperienceCardView[];
  readonly snapshotNote: string;
}

export const DEMO_QUERY = demoSnapshot.query;
export const DEMO_SNAPSHOT_NOTE = `快照 · 人工核对 ${demoSnapshot.reviewedAt} · 获取 ${demoSnapshot.fetchedAt.slice(0, 10)}`;

function snapshotRefs(): readonly ZhihuAnswerRef[] {
  return (demoSnapshot.items as readonly RawZhihuItem[])
    .map((item) =>
      toZhihuAnswerRef(item, {
        fetchedAt: demoSnapshot.fetchedAt,
        mode: "snapshot"
      })
    )
    .filter((ref): ref is ZhihuAnswerRef => ref !== null);
}

export function demoLegacyCardIds(): readonly string[] {
  return snapshotRefs().map((ref) => ref.answerId);
}

export type LoadWorkspaceResult =
  | { readonly ok: true; readonly workspace: DemoWorkspace }
  | { readonly ok: false };

export async function tryLoadWorkspace(
  loader: () => Promise<DemoWorkspace> = createDemoWorkspace
): Promise<LoadWorkspaceResult> {
  try {
    return { ok: true, workspace: await loader() };
  } catch {
    return { ok: false };
  }
}

export async function createDemoWorkspace(): Promise<DemoWorkspace> {
  const refs = snapshotRefs();
  const source = createZhihuSource({ mode: "snapshot", snapshot: refs });
  const store = createRoundtableStore();
  const result = await buildTable(
    {
      query: DEMO_QUERY,
      curator: {
        display: "看山整理",
        profile_ref: null,
        badges: [],
        role: "AI 起草",
        verified: false
      }
    },
    { source, store, clock: { now: () => demoSnapshot.fetchedAt } }
  );
  if (result.kind !== "draft") {
    throw new Error("演示快照不足三条，无法生成圆桌");
  }
  return {
    store,
    table: result.table,
    experiences: refs.map((ref) => buildExperienceCard(ref)),
    snapshotNote: DEMO_SNAPSHOT_NOTE
  };
}

export function buildDemoDetail(
  workspace: DemoWorkspace
): RoundtableDetail | null {
  const state = workspace.store.state(workspace.table.id);
  if (!state) {
    return null;
  }
  return buildRoundtableDetail(state.table, {
    favorite: state.favorite,
    grantedCapabilities: state.grantedCapabilities
  });
}

export function sampleQuestion(workspace: DemoWorkspace): string {
  return `能按「${workspace.table.title}」里的经验，教我先做哪一步吗？`;
}
