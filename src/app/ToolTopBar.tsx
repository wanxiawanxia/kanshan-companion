import type { ModelConfigView } from "../chat/protocol";
import { Icon } from "./Icon";
import { STAGES, type StageId } from "./toolState";

interface ToolTopBarProps {
  readonly stage: StageId;
  readonly model: ModelConfigView | null;
  readonly petSource: string;
  readonly onStageChange: (stage: StageId) => void;
  readonly onOpenSettings: () => void;
}

export function ToolTopBar({
  stage,
  model,
  petSource,
  onStageChange,
  onOpenSettings
}: ToolTopBarProps) {
  return (
    <header className="tool-topbar">
      <div className="tool-brand">
        <img className="tool-pet" src={petSource} alt="" />
        <span className="tool-name">看山·共进</span>
      </div>
      <ol className="tool-stages" aria-label="闭环阶段">
        {STAGES.map((item) => (
          <li key={item.id} className={item.id === stage ? "on" : undefined}>
            <button
              type="button"
              aria-current={item.id === stage ? "step" : undefined}
              onClick={() => onStageChange(item.id)}
            >
              {item.label}
            </button>
          </li>
        ))}
      </ol>
      <div className="tool-actions">
        <button
          type="button"
          className={`tool-chip ${model?.configured ? "ok" : "warn"}`}
          onClick={onOpenSettings}
        >
          {model?.configured ? "模型已配置" : "未配置模型"}
        </button>
        <button
          type="button"
          className="tool-icon-btn"
          onClick={onOpenSettings}
          aria-label="设置"
          title="设置"
        >
          <Icon name="settings" />
        </button>
      </div>
    </header>
  );
}
