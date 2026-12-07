import {
  axisSpec,
  formatFieldValue,
  secondsSpec,
  temperatureSpec,
  volumeSpec,
  weightSpec,
  type FieldSpec,
  type PumpAxis,
} from "@/lib/profile-fields";

export type ProfileStep = Record<string, unknown>;

/** Every number on a Step the ruler can bind to. */
export type StepFieldKey =
  | "temperature"
  | "target"
  | "cap"
  | "range"
  | "seconds"
  | "volume"
  | "weight"
  | "exit";

export const STEP_FIELDS: readonly StepFieldKey[] = [
  "temperature",
  "target",
  "cap",
  "range",
  "seconds",
  "volume",
  "weight",
  "exit",
];

export type ExitCondition = "over" | "under";

export type StepExit = { condition: ExitCondition; type: PumpAxis; value: number };

export function pumpOf(step: ProfileStep): PumpAxis {
  return step.pump === "flow" ? "flow" : "pressure";
}

/** The axis a Step doesn't control, which its limiter caps. */
export function capAxisOf(step: ProfileStep): PumpAxis {
  return pumpOf(step) === "flow" ? "pressure" : "flow";
}

export function sensorOf(step: ProfileStep) {
  return step.sensor === "water" ? "water" : "coffee";
}

export function transitionOf(step: ProfileStep) {
  return step.transition === "smooth" ? "smooth" : "fast";
}

export function readExit(step: ProfileStep): StepExit | null {
  const exit = asRecord(step.exit);

  if (!exit) {
    return null;
  }

  return {
    condition: exit.condition === "under" ? "under" : "over",
    type: exit.type === "flow" ? "flow" : "pressure",
    value: toNumber(exit.value),
  };
}

/**
 * A limiter caps the axis the Step doesn't control. The Bridge sends none when it's missing or its
 * value is 0, so both mean no cap.
 */
export function isLimiterOn(step: ProfileStep) {
  const limiter = asRecord(step.limiter);

  return limiter != null && toNumber(limiter.value) !== 0;
}

/** Whether a field has a tile right now: the cap and range need a limiter, the value an exit. */
export function isStepFieldShown(step: ProfileStep, field: StepFieldKey) {
  if (field === "cap" || field === "range") {
    return isLimiterOn(step);
  }

  return field === "exit" ? readExit(step) != null : true;
}

export function stepFieldSpec(step: ProfileStep, field: StepFieldKey): FieldSpec {
  const pump = pumpOf(step);
  const capAxis = capAxisOf(step);

  switch (field) {
    case "temperature":
      return temperatureSpec;
    case "target":
      return axisSpec(pump, pump === "flow" ? "Target flow" : "Target pressure");
    case "cap":
      return axisSpec(capAxis, capAxis === "flow" ? "Max flow" : "Max pressure", 0.1);
    case "range":
      return axisSpec(capAxis, "Range", 0.1);
    case "seconds":
      return secondsSpec;
    case "volume":
      return volumeSpec;
    case "weight":
      return weightSpec;
    case "exit": {
      const type = readExit(step)?.type ?? "pressure";

      return axisSpec(type, type === "flow" ? "Exit flow" : "Exit pressure", 0.1);
    }
  }
}

/** A stored value as a number. The Bridge always returns numbers, so anything else reads as 0. */
export function readStepValue(step: ProfileStep, field: StepFieldKey) {
  switch (field) {
    case "target":
      return toNumber(step[pumpOf(step)]);
    case "cap":
      return toNumber(asRecord(step.limiter)?.value);
    case "range":
      return toNumber(asRecord(step.limiter)?.range);
    case "exit":
      return readExit(step)?.value ?? 0;
    default:
      return toNumber(step[field]);
  }
}

/** The key a top-level field is stored under, or null for one nested in the limiter or exit. */
export function storedKeyOf(step: ProfileStep, field: StepFieldKey) {
  if (field === "target") {
    return pumpOf(step);
  }

  return field === "cap" || field === "range" || field === "exit" ? null : field;
}

/**
 * Writes one field and nothing else, so every other value stays exactly as stored. A cap, range,
 * or exit value is written only while its limiter or exit is on.
 */
export function writeStepValue(step: ProfileStep, field: StepFieldKey, value: number): ProfileStep {
  const key = storedKeyOf(step, field);

  if (key) {
    return { ...step, [key]: value };
  }

  const nested = field === "exit" ? asRecord(step.exit) : asRecord(step.limiter);

  if (!nested) {
    return step;
  }

  if (field === "exit") {
    return { ...step, exit: { ...nested, value } };
  }

  return { ...step, limiter: { ...nested, [field === "cap" ? "value" : "range"]: value } };
}

export function toNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function asRecord(value: unknown) {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}

/** A blank name displays as "Step N", but nothing is written into the name. */
export function getStepName(step: ProfileStep | undefined, index: number) {
  return typeof step?.name === "string" && step.name.trim() ? step.name : `Step ${index + 1}`;
}

/** The goal in short, as the Step list shows it: "F 4.0 mL/s", "P 8.5 bar". */
export function formatStepGoal(step: ProfileStep) {
  const spec = stepFieldSpec(step, "target");

  return `${pumpOf(step) === "flow" ? "F" : "P"} ${formatFieldValue(spec, readStepValue(step, "target"))} ${spec.unit}`;
}

/** The goal and how the Step ends, as the Step chart captions it: "F4 P>3", "P8.5 6s". */
export function formatStepCaption(step: ProfileStep) {
  const target = `${pumpOf(step) === "flow" ? "F" : "P"}${formatCompact(readStepValue(step, "target"))}`;
  const exit = readExit(step);

  if (exit) {
    return `${target} ${exit.type === "flow" ? "F" : "P"}${exit.condition === "under" ? "<" : ">"}${formatCompact(exit.value)}`;
  }

  return `${target} ${formatCompact(readStepValue(step, "seconds"))}s`;
}

function formatCompact(value: number) {
  return String(Number(value.toFixed(2)));
}
