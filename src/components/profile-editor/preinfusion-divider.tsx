import type { MouseEvent } from "react";
import { flushSync } from "react-dom";
import { ChevronDown, ChevronUp } from "lucide-react";

import type { StepDivider } from "@/lib/profile-step-structure";
import { useProfileDraftStore } from "@/stores/profile-draft-store";

interface PreinfusionDividerProps {
  divider: StepDivider;
}

const moveButtonClassName =
  "flex h-9 w-10 shrink-0 items-center justify-center rounded-[4px] text-status-info-foreground transition active:bg-status-info-foreground/20 disabled:opacity-30";

/**
 * The Preinfusion | Pour row in the Step list. Its buttons move where preinfusion ends by one Step,
 * and it stays in view as it moves.
 */
export function PreinfusionDivider({ divider }: PreinfusionDividerProps) {
  const moveDivider = useProfileDraftStore((state) => state.moveDivider);

  function handleMove(event: MouseEvent<HTMLButtonElement>, by: -1 | 1) {
    const button = event.currentTarget;

    flushSync(() => moveDivider(by));
    button.scrollIntoView({ block: "nearest" });
  }

  return (
    <div
      className="flex h-9 items-center border-y border-status-info-foreground/50 bg-status-info-foreground/10 px-1"
      data-testid="preinfusion-divider"
    >
      <button
        aria-label="End preinfusion one Step earlier"
        className={moveButtonClassName}
        disabled={!divider.canMoveUp}
        onClick={(event) => handleMove(event, -1)}
        type="button"
      >
        <ChevronUp aria-hidden className="size-4" />
      </button>
      <span className="min-w-0 flex-1 truncate text-center font-mono text-[0.7rem] font-semibold text-status-info-foreground">
        Preinfusion | Pour
      </span>
      <button
        aria-label="End preinfusion one Step later"
        className={moveButtonClassName}
        disabled={!divider.canMoveDown}
        onClick={(event) => handleMove(event, 1)}
        type="button"
      >
        <ChevronDown aria-hidden className="size-4" />
      </button>
    </div>
  );
}
