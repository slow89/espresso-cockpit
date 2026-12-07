/**
 * Field specs for the Step editor: the limits the Skin enforces, the ruler's grid, how values
 * display, and what the DE1 would actually run. Ticket 05 adds the rest of a Step's fields.
 */

export type ProfileStep = Record<string, unknown>;

export type PumpAxis = "pressure" | "flow";

/** The Step fields the ruler can bind to so far. */
export type StepFieldKey = "target" | "temperature";

export type FieldSpec = {
  label: string;
  unit: string;
  min: number;
  max: number;
  /** The fine step: one ruler tick, and the grid a ruler edit lands on. */
  step: number;
  coarseStep: number;
  /** The field's normal precision. Grid values display with this many decimals. */
  digits: number;
  /** Shown at 0 where 0 means off. */
  zeroLabel?: string;
  /** What the DE1 runs. Absent when the value isn't encoded. */
  encode?: (value: number) => number;
};

export type RulerTick = {
  /** Shown only on labelled ticks. Whole numbers drop the ".0". */
  label: string | null;
  inRange: boolean;
  /** From the needle, in px. */
  offsetPx: number;
  tier: "label" | "coarse" | "fine";
  value: number;
};

export const RULER_TICK_PX = 14;
const MIN_LABEL_GAP_PX = 70;
const GRID_TOLERANCE = 1e-6;

/** The DE1 stores pressure and flow in sixteenths, rounding half up. */
const toSixteenths = (value: number) => Math.floor(value * 16 + 0.5) / 16;
/** And temperatures in halves of a degree. */
const toHalves = (value: number) => Math.floor(value * 2 + 0.5) / 2;

const axisSpecs: Record<PumpAxis, FieldSpec> = {
  flow: {
    coarseStep: 0.5,
    digits: 1,
    encode: toSixteenths,
    label: "Flow",
    max: 15.9,
    min: 0,
    step: 0.1,
    unit: "mL/s",
  },
  pressure: {
    coarseStep: 0.5,
    digits: 1,
    encode: toSixteenths,
    label: "Pressure",
    max: 12,
    min: 0,
    step: 0.1,
    unit: "bar",
  },
};

export const temperatureSpec: FieldSpec = {
  coarseStep: 1,
  digits: 1,
  encode: toHalves,
  label: "Temperature",
  max: 105,
  min: 0,
  step: 0.5,
  unit: "°C",
};

export function pumpOf(step: ProfileStep): PumpAxis {
  return step.pump === "flow" ? "flow" : "pressure";
}

export function stepFieldSpec(step: ProfileStep, field: StepFieldKey): FieldSpec {
  if (field === "temperature") {
    return temperatureSpec;
  }

  const pump = pumpOf(step);

  return { ...axisSpecs[pump], label: pump === "flow" ? "Target flow" : "Target pressure" };
}

/** A stored value as a number. The Bridge always returns numbers, so anything else reads as 0. */
export function readStepValue(step: ProfileStep, field: StepFieldKey) {
  return toNumber(field === "temperature" ? step.temperature : step[pumpOf(step)]);
}

/** Writes one field and nothing else, so every other value stays exactly as stored. */
export function writeStepValue(step: ProfileStep, field: StepFieldKey, value: number): ProfileStep {
  return { ...step, [field === "temperature" ? "temperature" : pumpOf(step)]: value };
}

function toNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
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

  return `${target} ${formatCompact(toNumber(step.seconds))}s`;
}

export function readExit(step: ProfileStep) {
  const exit = step.exit;

  if (typeof exit !== "object" || exit === null) {
    return null;
  }

  const { condition, type, value } = exit as Record<string, unknown>;

  return {
    condition: condition === "under" ? "under" : "over",
    type: type === "flow" ? "flow" : "pressure",
    value: toNumber(value),
  } as const;
}

/** A limiter caps the axis the Step doesn't control. A value of 0, or none, means no cap. */
export function readLimiterValue(step: ProfileStep) {
  const limiter = step.limiter;

  return typeof limiter === "object" && limiter !== null
    ? toNumber((limiter as Record<string, unknown>).value)
    : 0;
}

function formatCompact(value: number) {
  return String(Number(value.toFixed(2)));
}

/**
 * A stored value shows as many decimals as it has, up to 3, so an off-grid value looks off-grid.
 * Grid values use the field's normal precision.
 */
export function formatFieldValue(spec: FieldSpec, value: number) {
  if (value === 0 && spec.zeroLabel) {
    return spec.zeroLabel;
  }

  const decimals = String(Number(value.toFixed(3))).split(".")[1]?.length ?? 0;

  return value.toFixed(Math.max(spec.digits, decimals));
}

/** What the DE1 would run instead, or null when it runs the value as shown. */
export function getMachineValue(spec: FieldSpec, value: number) {
  if (!spec.encode) {
    return null;
  }

  const encoded = spec.encode(value);

  return Math.abs(encoded - value) < GRID_TOLERANCE ? null : encoded;
}

export function formatMachineHint(machineValue: number) {
  return `machine ${Number(machineValue.toFixed(4))}`;
}

/**
 * Moves a value by whole grid steps and stores it at its grid step, rounded to the field's
 * decimals, so 9.0 + 0.1 is 9.1 and never 9.099999. An off-grid value first snaps to the
 * neighbouring grid value in the direction of travel. The result clamps to the field's limits.
 * A ruler drag passes the ticks moved since it started, so dragging back to 0 restores the start.
 */
export function offsetOnGrid(spec: FieldSpec, value: number, steps: number) {
  if (steps === 0) {
    return value;
  }

  const units = value / spec.step;
  const nearest = Math.round(units);
  const from =
    Math.abs(units - nearest) < GRID_TOLERANCE
      ? nearest
      : steps > 0
        ? Math.floor(units)
        : Math.ceil(units);
  const snapped = Number(((from + steps) * spec.step).toFixed(spec.digits));

  return Math.min(spec.max, Math.max(spec.min, snapped));
}

/** One press of a ruler end: the coarse step, up or down. */
export function nudgeByCoarseStep(spec: FieldSpec, value: number, direction: 1 | -1) {
  return offsetOnGrid(spec, value, direction * Math.round(spec.coarseStep / spec.step));
}

/**
 * The ticks either side of the needle. Labels sit at a "nice" multiple of the coarse step at least
 * 70px apart. Ticks are tiered: tall for labels, medium for coarse steps, short for fine steps.
 */
export function listRulerTicks(spec: FieldSpec, value: number, ticksEachSide: number) {
  const center = Math.round(value / spec.step);
  const fraction = value / spec.step - center;
  const coarseEvery = Math.max(1, Math.round(spec.coarseStep / spec.step));
  const labelEvery =
    [1, 2, 5, 10, 20, 50, 100]
      .map((factor) => factor * coarseEvery)
      .find((every) => every * RULER_TICK_PX >= MIN_LABEL_GAP_PX) ?? 100 * coarseEvery;

  return Array.from({ length: ticksEachSide * 2 + 1 }, (_, index): RulerTick => {
    const offset = index - ticksEachSide;
    const unit = center + offset;
    const tickValue = Number((unit * spec.step).toFixed(spec.digits));
    const tier = unit % labelEvery === 0 ? "label" : unit % coarseEvery === 0 ? "coarse" : "fine";

    return {
      inRange: tickValue >= spec.min && tickValue <= spec.max,
      label: tier === "label" ? String(tickValue) : null,
      offsetPx: (offset - fraction) * RULER_TICK_PX,
      tier,
      value: tickValue,
    };
  });
}
