import type { ExperienceCard, Seat } from "../data/schema";
import type { ExperienceCardView } from "../experience";
import type { DemoWorkspace } from "./workspace";

export type FilterId = "all" | "adopted" | "practiced";
export type StageId = "ask" | "experience" | "practice" | "return";

export const FILTERS: readonly { id: FilterId; label: string }[] = [
  { id: "all", label: "全部" },
  { id: "adopted", label: "已采纳" },
  { id: "practiced", label: "已实践" }
];

export const STAGES: readonly { id: StageId; label: string }[] = [
  { id: "ask", label: "提问" },
  { id: "experience", label: "经验" },
  { id: "practice", label: "实践" },
  { id: "return", label: "回流" }
];

export interface ToolItem {
  readonly id: string;
  readonly view: ExperienceCardView;
  readonly seat: Seat;
  readonly card: ExperienceCard;
}

export function buildToolItems(workspace: DemoWorkspace): ToolItem[] {
  const cards = workspace.table.seats.flatMap((seat) =>
    seat.cards.map((card) => ({ seat, card }))
  );
  const items: ToolItem[] = [];
  workspace.experiences.forEach((view, index) => {
    const match =
      cards.find(({ card }) => card.source.answer_ref === view.canonicalUrl) ??
      cards[index];
    if (!match) return;
    items.push({
      id: view.sourceId,
      view,
      seat: match.seat,
      card: match.card
    });
  });
  return items;
}

export function authorName(view: ExperienceCardView): string {
  return view.author.kind === "known" ? view.author.name : view.author.label;
}

export function timeLabel(view: ExperienceCardView): string {
  return view.time.value ?? view.time.label ?? "时间未知";
}

export function conditionsLabel(view: ExperienceCardView): string {
  return view.conditions.kind === "stated" && view.conditions.items.length > 0
    ? view.conditions.items.join("；")
    : "条件未说明";
}

export function modeLabel(view: ExperienceCardView): string {
  if (view.mode === "live") return "实时";
  if (view.mode === "user-url") return "用户提供";
  return "快照";
}

export function stalenessLabel(view: ExperienceCardView): string | null {
  const { staleness } = view.time;
  if (staleness.kind === "none") return null;
  if (staleness.kind === "unknown") {
    return view.time.value ? "版本影响未知（未标注适用版本）" : "时间未知";
  }
  return staleness.text;
}

export function itemTitle(item: ToolItem): string {
  const title = item.view.title?.trim() ?? "";
  const base =
    title.length > 0 ? title : item.card.claim.split("\n")[0]?.trim() ?? "";
  return base.length > 34 ? `${base.slice(0, 34)}…` : base;
}

export function queryTokens(query: string): readonly string[] {
  return query
    .trim()
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length >= 2);
}

export function matchesQuery(item: ToolItem, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) return true;
  const haystack = [
    item.card.claim,
    item.seat.scope,
    authorName(item.view),
    conditionsLabel(item.view),
    item.seat.applies_to.versions ?? ""
  ]
    .join(" ")
    .toLowerCase();
  const tokens = queryTokens(needle);
  return (
    tokens.some((token) => haystack.includes(token)) ||
    haystack.includes(needle)
  );
}

export function reconcileSelectedId(
  items: readonly ToolItem[],
  selectedId: string | null
): string | null {
  return items.find((item) => item.id === selectedId)?.id ?? items[0]?.id ?? null;
}

export function filterItems(
  items: readonly ToolItem[],
  filter: FilterId,
  adopted: readonly string[],
  practiced: readonly string[]
): ToolItem[] {
  if (filter === "adopted") {
    return items.filter((item) => adopted.includes(item.id));
  }
  if (filter === "practiced") {
    return items.filter((item) => practiced.includes(item.id));
  }
  return [...items];
}

export function deriveStage(input: {
  readonly adopted: readonly string[];
  readonly practiced: readonly string[];
  readonly hasDraft: boolean;
}): StageId {
  if (input.hasDraft) return "return";
  if (input.practiced.length > 0) return "practice";
  if (input.adopted.length > 0) return "experience";
  return "ask";
}
