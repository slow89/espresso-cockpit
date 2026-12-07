import type { ReactNode } from "react";
import { Pencil } from "lucide-react";

import { getSelectedStepIndex, type ProfileDraft } from "@/lib/profile-draft";
import { getStepName, readStepValue, stepFieldSpec, type StepFieldKey } from "@/lib/profile-fields";

import { ValueTile } from "./value-tile";

/** What the panel shows: the selected Step, or the profile's own settings. */
export type EditorPanel = "step" | "profile";

interface StepPanelProps {
  boundField: StepFieldKey;
  current: ProfileDraft;
  onBindField: (field: StepFieldKey) => void;
  onEditName: (stepKey: string) => void;
}

/** The selected Step's heading and its values. Ticket 05 fills in the other groups. */
export function StepPanel({ boundField, current, onBindField, onEditName }: StepPanelProps) {
  const steps = current.draft.steps ?? [];
  const index = getSelectedStepIndex(current);
  const step = steps[index];
  const stepKey = current.stepKeys[index];

  if (!step || !stepKey) {
    return null;
  }

  const tile = (field: StepFieldKey) => {
    const spec = stepFieldSpec(step, field);

    return (
      <ValueTile
        isBound={boundField === field}
        label={spec.label}
        onBind={() => onBindField(field)}
        spec={spec}
        value={readStepValue(step, field)}
      />
    );
  };

  return (
    <section aria-label="Step" className="flex min-w-0 flex-col gap-1.5">
      <button
        className="flex h-9 min-w-0 shrink-0 items-center gap-2 self-start rounded-[4px] px-1 text-left transition active:bg-panel"
        onClick={() => onEditName(stepKey)}
        type="button"
      >
        <span className="shrink-0 font-mono text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
          Step {index + 1} of {steps.length} ·{" "}
        </span>
        <span className="truncate font-mono text-[0.86rem] font-semibold">
          {getStepName(step, index)}
        </span>
        <Pencil aria-hidden className="size-3 shrink-0 text-muted-foreground" />
      </button>
      <div className="grid grid-cols-[0.8fr_1.3fr_0.9fr_1fr] gap-2">
        <StepGroup label="Temperature">{tile("temperature")}</StepGroup>
        <StepGroup label="Goal">{tile("target")}</StepGroup>
      </div>
    </section>
  );
}

interface StepGroupProps {
  children: ReactNode;
  label: string;
}

function StepGroup({ children, label }: StepGroupProps) {
  return (
    <section aria-label={label} className="flex min-w-0 flex-col gap-1">
      <p className="font-mono text-[0.66rem] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
        {label}
      </p>
      {children}
    </section>
  );
}
