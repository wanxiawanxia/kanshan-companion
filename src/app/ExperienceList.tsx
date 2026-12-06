import {
  authorName,
  FILTERS,
  filterItems,
  itemTitle,
  modeLabel,
  timeLabel,
  type FilterId,
  type ToolItem
} from "./toolState";

interface ExperienceListProps {
  readonly items: readonly ToolItem[];
  readonly filter: FilterId;
  readonly selectedId: string | null;
  readonly adopted: readonly string[];
  readonly practiced: readonly string[];
  readonly onFilter: (filter: FilterId) => void;
  readonly onSelect: (id: string) => void;
}

export function ExperienceList({
  items,
  filter,
  selectedId,
  adopted,
  practiced,
  onFilter,
  onSelect
}: ExperienceListProps) {
  const visible = filterItems(items, filter, adopted, practiced);

  return (
    <section className="tool-list" aria-label="经验">
      <div className="tool-list-head">
        <h2>经验</h2>
        <span className="tool-count">{visible.length}</span>
        <div className="tool-filters" role="tablist" aria-label="筛选">
          {FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={filter === item.id}
              className={filter === item.id ? "on" : undefined}
              onClick={() => onFilter(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>
      <ul className="tool-items">
        {visible.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              className={item.id === selectedId ? "on" : undefined}
              onClick={() => onSelect(item.id)}
              aria-current={item.id === selectedId ? "true" : undefined}
            >
              <span className="tool-item-title">{itemTitle(item)}</span>
              <span className="tool-item-meta">
                {authorName(item.view)} · {timeLabel(item.view)} ·{" "}
                {item.seat.applies_to.versions ?? "条件未说明"}
              </span>
              <span className="tool-item-tags">
                <span className="tool-tag">{modeLabel(item.view)}</span>
                {adopted.includes(item.id) ? (
                  <span className="tool-tag ok">已采纳</span>
                ) : null}
                {practiced.includes(item.id) ? (
                  <span className="tool-tag ok">已实践</span>
                ) : null}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {visible.length === 0 ? <p className="tool-empty">没有匹配的经验</p> : null}
    </section>
  );
}
