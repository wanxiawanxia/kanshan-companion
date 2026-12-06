import demoSnapshot from "../data/demo-snapshot.json";
import { createZhihuSource, type ZhihuSource } from "../adapters/zhihu";
import { toZhihuAnswerRef, type RawZhihuItem } from "../adapters/zhihu/raw";
import type { ZhihuAnswerRef } from "../adapters/zhihu/mapping";
import { searchZhihu, type ZhihuItem } from "../zhihu/api";
import { selectZhihuItems } from "../zhihu/select";
import { buildTable } from "../core/build-table";
import { listMcpServers, listMcpTools } from "../mcp/api";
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

/**
 * 实时条目 → 建桌/经验卡原料。时间按 002/design.md 的回答时间映射细则：
 * 只有一个时间戳（`EditTime`，缺失时已回退 `CreateTime`），缺了就保持缺失，
 * 由展示层标「时间未知」，不补造时间。
 */
export function toRawZhihuItem(item: ZhihuItem, reason: string): RawZhihuItem {
  const raw: RawZhihuItem = {
    ContentID: item.contentId,
    ContentType: item.contentType,
    Title: item.title,
    ContentText: item.excerpt,
    Url: item.url,
    AuthorName: item.authorName,
    AuthorBadgeText: item.authorBadge,
    SelectionReason: reason
  };
  return item.editTime > 0 ? { ...raw, EditTime: item.editTime } : raw;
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

export async function createLiveWorkspace(query: string): Promise<DemoWorkspace> {
    const trimmed = query.trim();
    if (!trimmed) throw new Error("检索词不能为空");
    const runner = {
        searchZhihu: async ({ query: value, limit }: { query: string; limit: number }) => {
            const items = await searchZhihu(value);
            return selectZhihuItems(items, value, limit).map<RawZhihuItem>(({ item, reason }) =>
                toRawZhihuItem(item, reason)
            );
        }
    };
    const source = createZhihuSource({ mode: "live", runner });
    const refs = await source.searchAnswers({ query: trimmed, limit: 10 });
    if (refs.length < 3) {
        throw new Error("实时结果不足 3 条，暂时无法建桌");
    }
    const staticSource: ZhihuSource = {
        async searchAnswers() {
            return refs;
        }
    };
    const store = createRoundtableStore();
    const result = await buildTable(
        {
            query: trimmed,
            curator: {
                display: "看山整理",
                profile_ref: null,
                badges: [],
                role: "AI 起草",
                verified: false
            }
        },
        { source: staticSource, store, clock: { now: () => new Date().toISOString() } }
    );
    if (result.kind !== "draft") {
        throw new Error("实时结果暂时无法建桌");
    }
    const capabilities: string[] = [];
    try {
        for (const server of await listMcpServers()) {
            if (!server.enabled) continue;
            for (const tool of await listMcpTools(server.id)) {
                capabilities.push(`${server.id}:${tool.name}`);
            }
        }
    } catch {
        // MCP 暂不可用时圆桌保持无能力声明。
    }
    let table = result.table;
    if (capabilities.length > 0) {
        table = {
            ...table,
            capabilities: {
                tools: [...new Set(capabilities)],
                permissions: [],
                notes: "能力来自本机已启用 MCP 工具；启用后仅记录本桌授权"
            }
        };
        const stored = store.upsert(table);
        if (stored.ok) table = stored.value;
    }
    return {
        store,
        table,
        experiences: refs.map((ref) => buildExperienceCard(ref)),
        snapshotNote: `实时 · 知乎开放平台 · ${new Date().toISOString().slice(0, 10)}`
    };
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

/** 实时检索成功后的界面提示：让“成功但无反馈”变成可核对的条数。 */
export function liveSearchNotice(count: number): string {
  return `已用知乎实时结果更新工作台：${count} 条经验`;
}
