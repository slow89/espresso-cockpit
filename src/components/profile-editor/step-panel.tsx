import type { ReactNode } from "react";
import { Pencil } from "lucide-react";

import { getSelectedStepIndex, type ProfileDraft } from "@/lib/profile-draft";
import { flagStepField } from "@/lib/profile-flags";
import type { PumpAxis } from "@/lib/profile-fields";
import {
  capAxisOf,
  getStepName,
  isLimiterOn,
  pumpOf,
  readExit,
  readStepValue,
  sensorOf,
  stepFieldSpec,
  transitionOf,
  type StepFieldKey,
} from "@/lib/profile-step";
import type { StepEdit } from "@/lib/profile-step-edits";
import { useProfileDraftStore } from "@/stores/profile-draft-store";

import { ChoiceToggle } from "./choice-toggle";
import { ValueTile } from "./value-tile";

/** What the panel shows: the selected Step, or the profile's own settings. */
export type EditorPanel = "step" | "profile";

const pumpOptions = [
  { label: "Pressure", value: "pressure" },
  { label: "Flow", value: "flow" },
] as const;
const transitionOptions = [
  { label: "Fast", value: "fast" },
  { label: "Smooth", value: "smooth" },
] as const;
const sensorOptions = [
  { label: "Coffee", value: "coffee" },
  { label: "Water", value: "water" },
] as const;
const exitOptions = [
  { label: "Off", value: "off" },
  { label: "Pressure", value: "pressure" },
  { label: "Flow", value: "flow" },
] as const;
const conditionOptions = [
  { label: "Over", value: "over" },
  { label: "Under", value: "under" },
] as const;

interface StepPanelProps {
  boundField: StepFieldKey;
  current: ProfileDraft;
  /** The Bridge runs no weight exits in Full gateway mode. */
  isFullGatewayMode: boolean;
  onBindField: (field: StepFieldKey) => void;
  onEditName: (stepKey: string) => void;
}

/**
 * The selected Step's heading and every field it has, in four groups with nothing hidden: a field
 * that's off shows Off, and only a cap, its range, and an exit's value wait for being turned on.
 */
export function StepPanel({
  boundField,
  current,
  isFullGatewayMode,
  onBindField,
  onEditName,
}: StepPanelProps) {
  const editStep = useProfileDraftStore((state) => state.editStep);
  const steps = current.draft.steps ?? [];
  const index = getSelectedStepIndex(current);
  const step = steps[index];
  const stepKey = current.stepKeys[index];

  if (!step || !stepKey) {
    return null;
  }

  const exit = readExit(step);
  const hasLimiter = isLimiterOn(step);
  const edit = (stepEdit: StepEdit) => editStep(stepKey, stepEdit);

  const tile = (field: StepFieldKey) => {
    const spec = stepFieldSpec(step, field);

    return (
      <ValueTile
        flag={flagStepField(step, field)}
        isBound={boundField === field}
        label={spec.label}
        onBind={() => onBindField(field)}
        spec={spec}
        value={readStepValue(step, field)}
      />
    );
  };

  function handleLimiter(on: boolean) {
    edit({ kind: "limiter", on });

    if (on) {
      onBindField("cap");
    }
  }

  function handleExit(type: PumpAxis | "off") {
    edit({ kind: "exit", type: type === "off" ? null : type });

    if (type !== "off") {
      onBindField("exit");
    }
  }

  return (
    <section aria-label="Step" className="flex min-w-0 flex-col gap-1">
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
      <div className="grid grid-cols-2 gap-x-2 gap-y-3 lg:grid-cols-[0.8fr_1.3fr_0.9fr_1fr]">
        <StepGroup label="Temperature">
          {tile("temperature")}
          <ChoiceToggle
            label="Sensor"
            onChange={(sensor) => edit({ kind: "sensor", sensor })}
            options={sensorOptions}
            value={sensorOf(step)}
          />
        </StepGroup>

        <StepGroup label="Goal">
          <div className="flex flex-wrap gap-1">
            <ChoiceToggle
              className="min-w-[112px] flex-1"
              label="Pump"
              onChange={(pump) => edit({ kind: "pump", pump })}
              options={pumpOptions}
              value={pumpOf(step)}
            />
            <ChoiceToggle
              className="min-w-[104px] flex-1"
              label="Transition"
              onChange={(transition) => edit({ kind: "transition", transition })}
              options={transitionOptions}
              value={transitionOf(step)}
            />
          </div>
          {tile("target")}
          <ChoiceToggle
            label="Limit"
            onChange={(choice) => handleLimiter(choice === "on")}
            options={[
              { label: "No limit", value: "off" },
              { label: capAxisOf(step) === "flow" ? "Max flow" : "Max pressure", value: "on" },
            ]}
            value={hasLimiter ? "on" : "off"}
          />
          {hasLimiter ? (
            <div className="grid grid-cols-2 gap-1">
              {tile("cap")}
              {tile("range")}
            </div>
          ) : null}
        </StepGroup>

        <StepGroup label="Stop after">
          {tile("seconds")}
          {tile("volume")}
          {tile("weight")}
          {isFullGatewayMode ? (
            <p className="text-[0.66rem] leading-4 text-status-warning-foreground">
              The Bridge doesn't run weight exits in Full gateway mode.
            </p>
          ) : null}
        </StepGroup>

        <StepGroup label="Move on if">
          <ChoiceToggle
            label="Exit type"
            onChange={handleExit}
            options={exitOptions}
            value={exit?.type ?? "off"}
          />
          {exit ? (
            <>
              <ChoiceToggle
                label="Condition"
                onChange={(condition) => edit({ condition, kind: "exit-condition" })}
                options={conditionOptions}
                value={exit.condition}
              />
              {tile("exit")}
            </>
          ) : (
            <p className="px-1 text-[0.72rem] leading-5 text-muted-foreground">
              Runs until a Stop after limit.
            </p>
          )}
        </StepGroup>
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
