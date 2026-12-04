import { formatBeverageType } from "@/lib/profile-library";
import type { WorkflowProfile } from "@/rest/types";

type Step = Record<string, unknown>;
type Pump = "pressure" | "flow";

type StepField = {
  label: string;
  read: (step: Step) => string;
  /** Absent means the field always compares. */
  applies?: (before: Step, after: Step) => boolean;
};

type ProfileField = {
  label: string;
  read: (profile: WorkflowProfile) => string;
};

/** A run of matched Steps that kept their order, ending at one pair, linked back by `previous`. */
type OrderedRun = {
  kept: number;
  length: number;
  previous: number;
};

/** After-Step index to the before-Step it continues, plus the before-Steps taken. */
type StepMatch = {
  beforeFor: Map<number, number>;
  used: Set<number>;
};

const pumpUnits: Record<Pump, string> = { flow: "mL/s", pressure: "bar" };
const otherPump: Record<Pump, Pump> = { flow: "pressure", pressure: "flow" };

const temperatureField: StepField = {
  label: "temperature",
  read: (step) => `${formatNumber(step.temperature)} °C`,
};

const stepFields: readonly StepField[] = [
  temperatureField,
  { label: "sensor", read: (step) => readText(step.sensor, "coffee") },
  { label: "transition", read: (step) => readText(step.transition, "fast") },
  { label: "max time", read: (step) => formatOrZero(step.seconds, "s", "Instant") },
  { label: "max volume", read: (step) => formatOrZero(step.volume, "mL", "Off") },
  { label: "weight exit", read: (step) => formatOrZero(step.weight, "g", "Off") },
  { label: "move on if", read: readExit },
  { label: "limiter", read: readLimiter },
  {
    applies: (before, after) =>
      isLimiterOn(before) && isLimiterOn(after) && readPump(before) === readPump(after),
    label: "limiter range",
    read: (step) => `${formatNumber(readLimiterObject(step)?.range)} ${limiterUnit(step)}`,
  },
];

const profileFields: readonly ProfileField[] = [
  { label: "Beverage", read: (profile) => formatBeverageType(profile.beverage_type) ?? "none" },
  {
    label: "Tank preheat",
    read: (profile) => formatOrZero(profile.tank_temperature, "°C", "Off"),
  },
  { label: "Stop at volume", read: (profile) => formatOrZero(profile.target_volume, "mL", "Off") },
  {
    label: "Preinfusion Steps",
    read: (profile) => formatNumber(profile.target_volume_count_start),
  },
];

/** One line per change to what the machine runs, from `before` to `after`. Empty when they run the same. */
export function summarizeChanges(before: WorkflowProfile, after: WorkflowProfile): string[] {
  const beforeSteps = readSteps(before);
  const afterSteps = readSteps(after);
  const { beforeFor, used } = matchSteps(beforeSteps, afterSteps);
  const moved = findMovedSteps(beforeFor);
  const temperatureShift = findTemperatureShift(beforeSteps, afterSteps, beforeFor);
  const lines: string[] = [];

  if (temperatureShift !== null) {
    lines.push(`Every Step ${formatSigned(temperatureShift)} °C`);
  }

  afterSteps.forEach((step, index) => {
    const name = readName(step);
    const beforeIndex = beforeFor.get(index);
    const position = `Step ${index + 1}`;

    if (beforeIndex === undefined) {
      lines.push(name ? `Added ${position} ${name}` : `Added ${position}`);
      return;
    }

    const previous = beforeSteps[beforeIndex];
    const previousName = readName(previous);
    const label = name || position;

    if (previousName !== name) {
      lines.push(`${position} · name ${previousName || "none"} → ${name || "none"}`);
    }

    if (moved.has(index)) {
      lines.push(`Moved ${label} to ${position}`);
    }

    lines.push(...describeStepChanges(label, previous, step, temperatureShift !== null));
  });

  beforeSteps.forEach((step, index) => {
    const name = readName(step);

    if (!used.has(index)) {
      lines.push(name ? `Removed Step ${index + 1} ${name}` : `Removed Step ${index + 1}`);
    }
  });

  for (const field of profileFields) {
    const was = field.read(before);
    const now = field.read(after);

    if (was !== now) {
      lines.push(`${field.label} ${was} → ${now}`);
    }
  }

  return lines;
}

function describeStepChanges(
  label: string,
  before: Step,
  after: Step,
  isTemperatureCollapsed: boolean,
) {
  const lines: string[] = [];
  const beforeTarget = readTarget(before);
  const afterTarget = readTarget(after);

  if (readPump(before) !== readPump(after)) {
    lines.push(
      `${label} · pump ${readPump(before)} ${beforeTarget} → ${readPump(after)} ${afterTarget}`,
    );
  } else if (beforeTarget !== afterTarget) {
    lines.push(`${label} · target ${beforeTarget} → ${afterTarget}`);
  }

  for (const field of stepFields) {
    if (isTemperatureCollapsed && field === temperatureField) {
      continue;
    }

    if (field.applies && !field.applies(before, after)) {
      continue;
    }

    const was = field.read(before);
    const now = field.read(after);

    if (was !== now) {
      lines.push(`${label} · ${field.label} ${was} → ${now}`);
    }
  }

  return lines;
}

/** By trimmed name first, so a Step added in the middle doesn't shift the rest, then by position. */
function matchSteps(beforeSteps: Step[], afterSteps: Step[]): StepMatch {
  const beforeFor = new Map<number, number>();
  const used = new Set<number>();

  afterSteps.forEach((step, index) => {
    const name = readName(step);
    const match = name
      ? beforeSteps.findIndex(
          (candidate, candidateIndex) => !used.has(candidateIndex) && readName(candidate) === name,
        )
      : -1;

    if (match >= 0) {
      beforeFor.set(index, match);
      used.add(match);
    }
  });

  afterSteps.forEach((_, index) => {
    if (!beforeFor.has(index) && index < beforeSteps.length && !used.has(index)) {
      beforeFor.set(index, index);
      used.add(index);
    }
  });

  return { beforeFor, used };
}

/**
 * The matched Steps outside the longest run that kept its order. Among equally long runs, the one
 * keeping the most Steps at their own position wins, and a Step that kept its position never reads
 * as moved, so a swap around a Step doesn't move it.
 */
function findMovedSteps(beforeFor: Map<number, number>) {
  const pairs = [...beforeFor.entries()].sort(([left], [right]) => left - right);
  const runs: OrderedRun[] = [];

  pairs.forEach(([after, before], index) => {
    const kept = Number(after === before);
    let run: OrderedRun = { kept, length: 1, previous: -1 };

    for (let earlier = 0; earlier < index; earlier += 1) {
      const extended = {
        kept: runs[earlier].kept + kept,
        length: runs[earlier].length + 1,
        previous: earlier,
      };

      if (pairs[earlier][1] < before && compareRuns(extended, run) > 0) {
        run = extended;
      }
    }

    runs.push(run);
  });

  let last = -1;

  runs.forEach((run, index) => {
    if (last < 0 || compareRuns(run, runs[last]) > 0) {
      last = index;
    }
  });

  const inOrder = new Set<number>();

  for (; last >= 0; last = runs[last].previous) {
    inOrder.add(pairs[last][0]);
  }

  return new Set(
    pairs
      .filter(([after, before]) => !inOrder.has(after) && after !== before)
      .map(([after]) => after),
  );
}

function compareRuns(left: OrderedRun, right: OrderedRun) {
  return left.length - right.length || left.kept - right.kept;
}

/** The shift every Step's temperature moved by, when it's the same non-zero amount for all. */
function findTemperatureShift(
  beforeSteps: Step[],
  afterSteps: Step[],
  beforeFor: Map<number, number>,
) {
  if (afterSteps.length < 2 || beforeFor.size !== afterSteps.length) {
    return null;
  }

  const shifts = afterSteps.map((step, index) =>
    roundToStored(
      readNumber(step.temperature) -
        readNumber(beforeSteps[beforeFor.get(index) ?? -1]?.temperature),
    ),
  );
  const [shift] = shifts;

  return shift !== 0 && shifts.every((entry) => entry === shift) ? shift : null;
}

function readSteps(profile: WorkflowProfile): Step[] {
  return (profile.steps ?? []).filter(
    (step): step is Step => typeof step === "object" && step !== null,
  );
}

function readName(step: Step) {
  return readText(step.name, "");
}

function readText(value: unknown, fallback: string) {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function readNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function readPump(step: Step): Pump {
  return step.pump === "flow" ? "flow" : "pressure";
}

function readTarget(step: Step) {
  const pump = readPump(step);

  return `${formatNumber(step[pump])} ${pumpUnits[pump]}`;
}

function readExit(step: Step) {
  const exit = step.exit;

  if (typeof exit !== "object" || exit === null) {
    return "Off";
  }

  const { condition, type, value } = exit as Record<string, unknown>;
  const pump: Pump = type === "flow" ? "flow" : "pressure";

  return `${pump} ${readText(condition, "over")} ${formatNumber(value)} ${pumpUnits[pump]}`;
}

function readLimiterObject(step: Step) {
  const limiter = step.limiter;

  return typeof limiter === "object" && limiter !== null
    ? (limiter as Record<string, unknown>)
    : null;
}

function isLimiterOn(step: Step) {
  return readNumber(readLimiterObject(step)?.value) > 0;
}

function limiterUnit(step: Step) {
  return pumpUnits[otherPump[readPump(step)]];
}

function readLimiter(step: Step) {
  if (!isLimiterOn(step)) {
    return "Off";
  }

  const value = formatNumber(readLimiterObject(step)?.value);

  return `max ${otherPump[readPump(step)]} ${value} ${limiterUnit(step)}`;
}

/** As many decimals as stored, up to 3, so an off-grid value still looks off-grid. */
function formatNumber(value: unknown) {
  return String(roundToStored(readNumber(value)));
}

function formatOrZero(value: unknown, unit: string, zeroLabel: string) {
  const text = formatNumber(value);

  return text === "0" ? zeroLabel : `${text} ${unit}`;
}

function formatSigned(value: number) {
  return value > 0 ? `+${formatNumber(value)}` : `−${formatNumber(-value)}`;
}

function roundToStored(value: number) {
  return Number(value.toFixed(3));
}
