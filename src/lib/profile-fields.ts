/**
 * Field specs for the profile editor: the limits the Skin enforces, the ruler's grid, how values
 * display, and what a DE1 would actually run. The encoders copy the Bridge's own expressions, so a
 * stored value past the wrap point shows what the machine would run instead.
 */

export type PumpAxis = "pressure" | "flow";

export type FieldSpec = {
  label: string;
  unit: string;
  min: number;
  max: number;
  /** The fine step: one ruler tick, and the grid a ruler edit lands on. */
  step: number | ((value: number) => number);
  coarseStep: number;
  /** The field's normal precision. Grid values display with this many decimals. */
  digits: number | ((value: number) => number);
  /** Shown at 0 where 0 means off. */
  zeroLabel?: string;
  /** What the DE1 runs. Absent when the value isn't encoded. */
  encode?: (value: number) => number;
  /** Whether the machine would wrap the value into something else entirely. */
  wraps?: (value: number) => boolean;
  /** Maps values to whole ruler ticks, for a field whose step changes partway. */
  grid?: { fromTicks: (ticks: number) => number; toTicks: (value: number) => number };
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
/** Max time moves in tenths up to here, then in whole seconds, as the DE1 encodes it. */
const SECONDS_TENTHS_BELOW = 12.75;

/** The Bridge writes pressure and flow as one byte of sixteenths, rounding half up. */
const sixteenthsByte = (value: number) => Math.trunc(0.5 + value * 16);
/** And temperatures as one byte of half degrees. */
const halvesByte = (value: number) => Math.trunc(0.5 + value * 2);
const wrapsByte = (raw: number) => raw < 0 || raw > 255;

/** Max time is one byte: tenths below 12.75 s, whole seconds from there, and 127 s at most. */
function encodeSeconds(value: number) {
  if (value >= SECONDS_TENTHS_BELOW) {
    return Math.min(127, Math.trunc(0.5 + value));
  }

  const raw = Math.trunc(0.5 + value * 10) & 0xff;

  return raw & 0x80 ? raw & 0x7f : raw / 10;
}

const axisSpecs: Record<PumpAxis, FieldSpec> = {
  flow: {
    coarseStep: 0.5,
    digits: 1,
    encode: (value) => (sixteenthsByte(value) & 0xff) / 16,
    label: "Flow",
    max: 15.9,
    min: 0,
    step: 0.1,
    unit: "mL/s",
    wraps: (value) => wrapsByte(sixteenthsByte(value)),
  },
  pressure: {
    coarseStep: 0.5,
    digits: 1,
    encode: (value) => (sixteenthsByte(value) & 0xff) / 16,
    label: "Pressure",
    max: 12,
    min: 0,
    step: 0.1,
    unit: "bar",
    wraps: (value) => wrapsByte(sixteenthsByte(value)),
  },
};

export const temperatureSpec: FieldSpec = {
  coarseStep: 1,
  digits: 1,
  encode: (value) => (halvesByte(value) & 0xff) / 2,
  label: "Temperature",
  max: 105,
  min: 0,
  step: 0.5,
  unit: "°C",
  wraps: (value) => value < 0 || wrapsByte(halvesByte(value)),
};

export const secondsSpec: FieldSpec = {
  coarseStep: 1,
  digits: (value) => (value < SECONDS_TENTHS_BELOW ? 1 : 0),
  encode: encodeSeconds,
  grid: {
    fromTicks: (ticks) => (ticks <= 127 ? Number((ticks / 10).toFixed(1)) : ticks - 115),
    toTicks: (value) => (value < SECONDS_TENTHS_BELOW ? value * 10 : value + 115),
  },
  label: "Max time",
  max: 127,
  min: 0,
  step: (value) => (value < SECONDS_TENTHS_BELOW ? 0.1 : 1),
  unit: "s",
  wraps: (value) => value < 0,
  zeroLabel: "Instant",
};

export const volumeSpec: FieldSpec = {
  coarseStep: 10,
  digits: 0,
  // Ten bits of whole mL: 1024 runs as 0, which means no limit.
  encode: (value) => Math.trunc(value) & 1023,
  label: "Max volume",
  max: 1023,
  min: 0,
  step: 1,
  unit: "mL",
  wraps: (value) => Math.trunc(value) < 0 || Math.trunc(value) > 1023,
  zeroLabel: "Off",
};

/** The Bridge compares weight itself, so it isn't encoded and can't wrap. */
export const weightSpec: FieldSpec = {
  coarseStep: 1,
  digits: 1,
  label: "Weight",
  max: 1000,
  min: 0,
  step: 0.1,
  unit: "g",
  zeroLabel: "Off",
};

export const tankPreheatSpec: FieldSpec = {
  coarseStep: 1,
  digits: 0,
  // Rounded half away from zero into a 32-bit register, so it can't wrap.
  encode: (value) => Math.sign(value) * Math.round(Math.abs(value)),
  label: "Tank preheat",
  max: 45,
  min: 0,
  step: 1,
  unit: "°C",
  zeroLabel: "Off",
};

/** Not sent to the machine: the Bridge stops the shot itself. */
export const stopAtVolumeSpec: FieldSpec = {
  coarseStep: 10,
  digits: 0,
  label: "Stop at volume",
  max: 2000,
  min: 0,
  step: 1,
  unit: "mL",
  zeroLabel: "Off",
};

export function axisSpec(axis: PumpAxis, label: string, min = 0): FieldSpec {
  return { ...axisSpecs[axis], label, min };
}

function toTicks(spec: FieldSpec, value: number) {
  return spec.grid ? spec.grid.toTicks(value) : value / (spec.step as number);
}

function fromTicks(spec: FieldSpec, ticks: number) {
  if (spec.grid) {
    return spec.grid.fromTicks(ticks);
  }

  const value = ticks * (spec.step as number);

  return Number(value.toFixed(digitsAt(spec, value)));
}

function digitsAt(spec: FieldSpec, value: number) {
  return typeof spec.digits === "number" ? spec.digits : spec.digits(value);
}

/** One ruler tick at this value, for the ruler's caption. */
export function fineStepAt(spec: FieldSpec, value: number) {
  return typeof spec.step === "number" ? spec.step : spec.step(value);
}

function clamp(spec: FieldSpec, value: number) {
  return Math.min(spec.max, Math.max(spec.min, value));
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

  return value.toFixed(Math.max(digitsAt(spec, value), decimals));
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
 * neighbouring grid value in the direction of travel, and a value outside the range snaps to the
 * nearest limit on the first tick. The result clamps to the field's limits. A ruler drag passes
 * the ticks moved since it started, so dragging back to 0 restores the start.
 */
export function offsetOnGrid(spec: FieldSpec, value: number, steps: number) {
  if (steps === 0) {
    return value;
  }

  let from: number;

  if (value > spec.max) {
    from = Math.round(toTicks(spec, spec.max)) + 1;
  } else if (value < spec.min) {
    from = Math.round(toTicks(spec, spec.min)) - 1;
  } else {
    const ticks = toTicks(spec, value);
    const nearest = Math.round(ticks);

    from =
      Math.abs(ticks - nearest) < GRID_TOLERANCE
        ? nearest
        : steps > 0
          ? Math.floor(ticks)
          : Math.ceil(ticks);
  }

  return clamp(spec, fromTicks(spec, from + steps));
}

/** One press of a ruler end: the coarse step, up or down, landing on the grid. */
export function nudgeByCoarseStep(spec: FieldSpec, value: number, direction: 1 | -1) {
  const target = toTicks(spec, value + direction * spec.coarseStep);
  const ticks =
    direction > 0 ? Math.floor(target + GRID_TOLERANCE) : Math.ceil(target - GRID_TOLERANCE);

  return clamp(spec, fromTicks(spec, ticks));
}

function isMultipleOf(value: number, of: number) {
  const ratio = value / of;

  return Math.abs(ratio - Math.round(ratio)) < GRID_TOLERANCE;
}

/**
 * The ticks either side of the needle. Labels sit at a "nice" multiple of the coarse step at least
 * 70px apart. Ticks are tiered: tall for labels, medium for coarse steps, short for fine steps.
 */
export function listRulerTicks(spec: FieldSpec, value: number, ticksEachSide: number) {
  const exact = toTicks(spec, value);
  const center = Math.round(exact);
  const fraction = exact - center;

  return Array.from({ length: ticksEachSide * 2 + 1 }, (_, index): RulerTick => {
    const offset = index - ticksEachSide;
    const tickValue = fromTicks(spec, center + offset);
    const step = fineStepAt(spec, tickValue);
    const coarseEvery = Math.max(1, Math.round(spec.coarseStep / step));
    const labelEvery =
      [1, 2, 5, 10, 20, 50, 100]
        .map((factor) => factor * coarseEvery)
        .find((every) => every * RULER_TICK_PX >= MIN_LABEL_GAP_PX) ?? 100 * coarseEvery;
    const tier = isMultipleOf(tickValue, labelEvery * step)
      ? "label"
      : isMultipleOf(tickValue, spec.coarseStep)
        ? "coarse"
        : "fine";

    return {
      inRange: tickValue >= spec.min && tickValue <= spec.max,
      label: tier === "label" ? String(tickValue) : null,
      offsetPx: (offset - fraction) * RULER_TICK_PX,
      tier,
      value: tickValue,
    };
  });
}
