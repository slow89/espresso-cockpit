import { Settings2 } from "lucide-react";

import { getSelectedStepIndex, type ProfileDraft } from "@/lib/profile-draft";
import { getProfileFlagLevel, getStepFlagLevel } from "@/lib/profile-flags";
import { formatStepGoal, getStepName } from "@/lib/profile-step";
import { getStepLayout } from "@/lib/profile-step-structure";
import { cn } from "@/lib/utils";

import { PreinfusionDivider } from "./preinfusion-divider";
import { StepListToolbar } from "./step-list-toolbar";
import type { EditorPanel } from "./step-panel";
import { FlagDot } from "./value-tile";

const selectedRowClassName = "bg-highlight/12 shadow-[inset_3px_0_0_rgba(208,169,84,0.9)]";

interface StepListProps {
  current: ProfileDraft;
  onSelectStep: (stepKey: string) => void;
  onShowProfileSettings: () => void;
  panel: EditorPanel;
}

/**
 * The left column: Profile settings, then one row per Step with the Preinfusion | Pour divider
 * among them, and the toolbar at the foot. The rows scroll once the Steps outgrow them.
 */
export function StepList({ current, onSelectStep, onShowProfileSettings, panel }: StepListProps) {
  const selectedIndex = getSelectedStepIndex(current);
  const { divider } = getStepLayout(current);
  const rows = (current.draft.steps ?? []).map((step, index) => {
    const stepKey = current.stepKeys[index] ?? `${index}`;
    const isSelected = panel === "step" && index === selectedIndex;

    return (
      <button
        aria-current={isSelected ? "true" : undefined}
        className={cn(
          "flex h-10 w-full items-center gap-2 border-b border-border/20 px-2.5 text-left",
          isSelected ? selectedRowClassName : "active:bg-panel",
        )}
        data-step-row={stepKey}
        data-testid="step-row"
        key={stepKey}
        onClick={() => onSelectStep(stepKey)}
        type="button"
      >
        <span className="w-5 shrink-0 font-mono text-[0.7rem] tabular-nums text-muted-foreground">
          {index + 1}
        </span>
        <span className="min-w-0 flex-1 truncate text-[0.8rem] font-medium">
          {getStepName(step, index)}
        </span>
        <FlagDot level={getStepFlagLevel(step)} />
        <span className="shrink-0 font-mono text-[0.66rem] tabular-nums text-muted-foreground">
          {formatStepGoal(step)}
        </span>
      </button>
    );
  });

  rows.splice(divider.position, 0, <PreinfusionDivider divider={divider} key="divider" />);

  return (
    <aside className="flex min-h-0 flex-col border-r border-border/40 bg-panel-strong/20">
      <button
        aria-current={panel === "profile" ? "true" : undefined}
        className={cn(
          "flex h-10 shrink-0 items-center gap-2 border-b border-border/40 px-2.5 text-left font-mono text-[0.74rem] font-semibold",
          panel === "profile" ? `${selectedRowClassName} text-foreground` : "text-muted-foreground",
        )}
        onClick={onShowProfileSettings}
        type="button"
      >
        <Settings2 aria-hidden className="size-4" />
        <span className="min-w-0 flex-1 truncate">Profile settings</span>
        <FlagDot level={getProfileFlagLevel(current.draft)} />
      </button>

      <div className="min-h-0 flex-1 overflow-y-auto" data-testid="step-list">
        {rows}
      </div>
      <StepListToolbar current={current} isStepShown={panel === "step"} />
    </aside>
  );
}
