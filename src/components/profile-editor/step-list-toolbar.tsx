import { flushSync } from "react-dom";
import { ArrowDown, ArrowUp, CopyPlus, ListPlus, Trash2, type LucideIcon } from "lucide-react";

import { getSelectedStepIndex, type ProfileDraft } from "@/lib/profile-draft";
import { getStepToolbar, type StepListAction } from "@/lib/profile-step-structure";
import { showStepDeletedToast } from "@/lib/toast";
import { useProfileDraftStore } from "@/stores/profile-draft-store";

import { revealStep } from "./reveal-step";

interface StepListToolbarProps {
  current: ProfileDraft;
  /** Whether the panel shows a Step rather than Profile settings. */
  isStepShown: boolean;
}

/** The foot of the Step list: five buttons acting on the selected Step, and why any are off. */
export function StepListToolbar({ current, isStepShown }: StepListToolbarProps) {
  const addStepAfter = useProfileDraftStore((state) => state.addStepAfter);
  const deleteStep = useProfileDraftStore((state) => state.deleteStep);
  const duplicateStep = useProfileDraftStore((state) => state.duplicateStep);
  const moveStep = useProfileDraftStore((state) => state.moveStep);
  const restoreDeletedStep = useProfileDraftStore((state) => state.restoreDeletedStep);
  const { disabled, reasons } = getStepToolbar(current, isStepShown);
  const stepKey = current.stepKeys[getSelectedStepIndex(current)] ?? "";
  const buttons: Array<{
    action: StepListAction;
    Icon: LucideIcon;
    label: string;
    run: () => void;
  }> = [
    {
      action: "addAfter",
      Icon: ListPlus,
      label: "Add Step after",
      run: () => addStepAfter(stepKey),
    },
    {
      action: "duplicate",
      Icon: CopyPlus,
      label: "Duplicate Step",
      run: () => duplicateStep(stepKey),
    },
    { action: "moveUp", Icon: ArrowUp, label: "Move Step up", run: () => moveStep(stepKey, -1) },
    {
      action: "moveDown",
      Icon: ArrowDown,
      label: "Move Step down",
      run: () => moveStep(stepKey, 1),
    },
    { action: "delete", Icon: Trash2, label: "Delete Step", run: handleDelete },
  ];

  function handleDelete() {
    const deletion = deleteStep(stepKey);

    if (deletion) {
      showStepDeletedToast(deletion.label, () => changeList(() => restoreDeletedStep(deletion)));
    }
  }

  return (
    <div className="shrink-0 border-t border-border/40 px-1.5 py-1.5">
      <div className="flex justify-between">
        {buttons.map(({ action, Icon, label, run }) => (
          <button
            aria-label={label}
            className="flex size-10 items-center justify-center rounded-[4px] border border-border/60 bg-panel/60 text-foreground transition active:bg-highlight/25 disabled:opacity-35"
            disabled={disabled[action]}
            key={action}
            onClick={() => changeList(run)}
            title={label}
            type="button"
          >
            <Icon aria-hidden className="size-[18px]" />
          </button>
        ))}
      </div>
      {reasons.map((reason) => (
        <p className="px-0.5 pt-1 text-[0.66rem] leading-tight text-muted-foreground" key={reason}>
          {reason}
        </p>
      ))}
    </div>
  );
}

/** Applies a change to the list, then scrolls the Step it left selected into view. */
function changeList<T>(change: () => T): T {
  const result = flushSync(change);
  const stepKey = useProfileDraftStore.getState().current?.selectedStepKey;

  if (stepKey) {
    revealStep(stepKey);
  }

  return result;
}
