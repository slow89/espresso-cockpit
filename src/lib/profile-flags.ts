import type { FieldSpec } from "@/lib/profile-fields";
import {
  getStepName,
  isStepFieldShown,
  readExit,
  readStepValue,
  STEP_FIELDS,
  stepFieldSpec,
  type ProfileStep,
  type StepFieldKey,
} from "@/lib/profile-step";
import {
  MAX_STEPS,
  profileFieldSpec,
  readPreinfusionBoundary,
  readProfileValue,
  type ProfileFieldKey,
} from "@/lib/profile-settings";
import type { WorkflowProfile } from "@/rest/types";

/**
 * Flags on stored values. Nothing is clamped on load, so a value the editor wouldn't write is
 * called out instead: blocking when the machine would wrap it into something else, which disables
 * Save, and a warning when it's outside the editor's range but would still run, which doesn't.
 */
export type FlagLevel = "blocking" | "warning";

export type FieldFlag = { level: FlagLevel; note: string };

type ProfileFlagKey = ProfileFieldKey | "steps" | "boundary";

export function flagFieldValue(spec: FieldSpec, value: number): FieldFlag | null {
  if (spec.wraps?.(value) && spec.encode) {
    return { level: "blocking", note: `Runs as ${formatRunValue(spec, spec.encode(value))}` };
  }

  if (value > spec.max) {
    return { level: "warning", note: `Over ${spec.max} ${spec.unit}` };
  }

  return value < spec.min ? { level: "warning", note: `Under ${spec.min} ${spec.unit}` } : null;
}

/**
 * A field's flag, or null. An exit the machine reads as 0 is flagged for what it does: "over 0"
 * moves on at once, and "under 0" never does.
 */
export function flagStepField(step: ProfileStep, field: StepFieldKey): FieldFlag | null {
  if (!isStepFieldShown(step, field)) {
    return null;
  }

  const spec = stepFieldSpec(step, field);
  const value = readStepValue(step, field);
  const flag = flagFieldValue(spec, value);
  const exit = field === "exit" ? readExit(step) : null;

  if (flag?.level !== "blocking" && exit && spec.encode?.(value) === 0) {
    return { level: "warning", note: exit.condition === "over" ? "Fires at once" : "Never fires" };
  }

  return flag;
}

/** The worst flag on a Step, for its dot in the list and the chart. */
export function getStepFlagLevel(step: ProfileStep): FlagLevel | null {
  return worstOf(STEP_FIELDS.map((field) => flagStepField(step, field)));
}

/** Flags on the profile itself, rather than on one of its Steps. */
export function listProfileFlags(profile: WorkflowProfile) {
  const stepCount = profile.steps?.length ?? 0;
  const boundary = readPreinfusionBoundary(profile);
  const flags: Array<{ flag: FieldFlag; key: ProfileFlagKey }> = [];

  if (stepCount > MAX_STEPS) {
    flags.push({
      flag: { level: "blocking", note: `A profile holds at most ${MAX_STEPS} Steps` },
      key: "steps",
    });
  }

  if (boundary < 0 || boundary > stepCount) {
    const note =
      boundary < 0 ? "Preinfusion boundary is below 0" : "Preinfusion ends past the last Step";

    flags.push({ flag: { level: "warning", note }, key: "boundary" });
  }

  for (const key of ["tank_temperature", "target_volume"] as const) {
    const flag = flagFieldValue(profileFieldSpec(key), readProfileValue(profile, key));

    if (flag) {
      flags.push({ flag, key });
    }
  }

  return flags;
}

export function getProfileFlagLevel(profile: WorkflowProfile): FlagLevel | null {
  return worstOf(listProfileFlags(profile).map(({ flag }) => flag));
}

/** Why the profile can't be written, for Save and Use for next shot, or null when it can. */
export function findBlockingProblem(profile: WorkflowProfile) {
  const profileFlag = listProfileFlags(profile).find(({ flag }) => flag.level === "blocking");

  if (profileFlag) {
    return lowerFirst(profileFlag.flag.note);
  }

  const steps = profile.steps ?? [];

  for (const [index, step] of steps.entries()) {
    for (const field of STEP_FIELDS) {
      const flag = flagStepField(step, field);

      if (flag?.level === "blocking") {
        const label = stepFieldSpec(step, field).label.toLowerCase();

        return `${getStepName(step, index)}'s ${label} ${lowerFirst(flag.note)}`;
      }
    }
  }

  return null;
}

/** What would run, as plainly as it reads: "0 bar", "15.9375 bar", "Off". */
function formatRunValue(spec: FieldSpec, value: number) {
  return value === 0 && spec.zeroLabel
    ? spec.zeroLabel
    : `${Number(value.toFixed(4))} ${spec.unit}`;
}

function worstOf(flags: Array<FieldFlag | null>): FlagLevel | null {
  if (flags.some((flag) => flag?.level === "blocking")) {
    return "blocking";
  }

  return flags.some((flag) => flag?.level === "warning") ? "warning" : null;
}

function lowerFirst(text: string) {
  return `${text.charAt(0).toLowerCase()}${text.slice(1)}`;
}
