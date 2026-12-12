import { z } from "zod";

import type { PumpAxis } from "@/lib/profile-fields";
import {
  isLimiterOn,
  pumpOf,
  readExit,
  readStepValue,
  sensorOf,
  storedKeyOf,
  transitionOf,
  writeStepValue,
  type ExitCondition,
  type ProfileStep,
  type StepFieldKey,
} from "@/lib/profile-step";

const capMemorySchema = z.object({ range: z.number(), value: z.number() });
const exitMemorySchema = z.object({ condition: z.enum(["over", "under"]), value: z.number() });

function byAxis<T extends z.ZodType>(schema: T) {
  return z.object({ flow: schema.optional(), pressure: schema.optional() });
}

/**
 * What a Step remembers while its draft is open, so turning something off and on, or switching
 * pump mode or exit type, brings the last value back. It's stored with the draft.
 */
export const stepMemorySchema = z.object({
  /** The last cap in each pump mode, kept while the limiter is off. */
  caps: byAxis(capMemorySchema).optional(),
  /** The last exit of each type, kept while the exit is off or of the other type. */
  exits: byAxis(exitMemorySchema).optional(),
  /** The goal last left in each pump mode, in its stored form: `pump`, the target, the limiter. */
  goals: byAxis(z.record(z.string(), z.unknown())).optional(),
});

export type StepMemory = z.infer<typeof stepMemorySchema>;

export type StepEdit =
  | { kind: "value"; field: StepFieldKey; value: number }
  | { kind: "pump"; pump: PumpAxis }
  | { kind: "limiter"; on: boolean }
  | { kind: "exit"; type: PumpAxis | null }
  | { kind: "exit-condition"; condition: ExitCondition }
  | { kind: "sensor"; sensor: "coffee" | "water" }
  | { kind: "transition"; transition: "fast" | "smooth" };

type EditResult = { memory: StepMemory; step: ProfileStep };

const GOAL_KEYS = ["pump", "pressure", "flow", "limiter"];
/** Where a mode the Step hasn't used yet in this draft starts. */
const FRESH_TARGET: Record<PumpAxis, number> = { flow: 2, pressure: 9 };
const FRESH_CAP = { range: 0.6, value: 0.1 };
const FRESH_EXIT_VALUE = 0.1;

/**
 * Applies one edit to a Step. `base` is the Step as it was loaded or last saved, whose exact stored
 * form comes back whenever an edit returns a value to it, so undoing leaves no trace.
 */
export function applyStepEdit(
  step: ProfileStep,
  base: ProfileStep | undefined,
  memory: StepMemory,
  edit: StepEdit,
): EditResult {
  switch (edit.kind) {
    case "value":
      return { memory, step: editValue(step, base, edit.field, edit.value) };
    case "pump":
      return switchPump(step, memory, edit.pump);
    case "limiter":
      return setLimiter(step, base, memory, edit.on);
    case "exit":
      return setExit(step, base, memory, edit.type);
    case "exit-condition": {
      const exit = step.exit;

      return typeof exit === "object" && exit !== null
        ? { memory, step: { ...step, exit: { ...exit, condition: edit.condition } } }
        : { memory, step };
    }
    case "sensor":
      return { memory, step: setOption(step, base, "sensor", edit.sensor, sensorOf) };
    case "transition":
      return { memory, step: setOption(step, base, "transition", edit.transition, transitionOf) };
  }
}

/** Copies `key` from `source` exactly as stored, including its absence. */
export function withStoredForm<T extends Record<string, unknown>>(
  target: T,
  source: Record<string, unknown>,
  key: string,
): T {
  if (key in source) {
    return { ...target, [key]: source[key] };
  }

  const { [key]: _dropped, ...rest } = target;

  return rest as T;
}

/**
 * A ruler edit. A value moved back to the base's restores the base's stored form, and weight Off
 * is saved as `null`, as the Bridge writes it.
 */
function editValue(
  step: ProfileStep,
  base: ProfileStep | undefined,
  field: StepFieldKey,
  value: number,
) {
  const key = storedKeyOf(step, field);
  const isSameMode = field !== "target" || (base != null && pumpOf(base) === pumpOf(step));

  if (key && base && isSameMode && readStepValue(base, field) === value) {
    return withStoredForm(step, base, key);
  }

  return field === "weight" && value === 0
    ? { ...step, weight: null }
    : writeStepValue(step, field, value);
}

/**
 * Each mode keeps its own pair: the target with its cap. Switching brings back the other mode's
 * pair exactly, and a cap never carries over to the other axis. Exits and everything else stay.
 */
function switchPump(step: ProfileStep, memory: StepMemory, pump: PumpAxis): EditResult {
  const current = pumpOf(step);

  if (current === pump) {
    return { memory, step };
  }

  const leftGoal = Object.fromEntries(
    Object.entries(step).filter(([key]) => GOAL_KEYS.includes(key)),
  );
  const kept = Object.fromEntries(Object.entries(step).filter(([key]) => !GOAL_KEYS.includes(key)));
  const restored = memory.goals?.[pump] ?? { limiter: null, pump, [pump]: FRESH_TARGET[pump] };

  return {
    memory: { ...memory, goals: remember(memory.goals, current, leftGoal) },
    step: { ...kept, ...restored },
  };
}

/**
 * Off is saved as `null`, except that a limiter that was off when loaded comes back in its exact
 * stored form. On brings back this mode's last cap.
 */
function setLimiter(
  step: ProfileStep,
  base: ProfileStep | undefined,
  memory: StepMemory,
  on: boolean,
): EditResult {
  if (on === isLimiterOn(step)) {
    return { memory, step };
  }

  const mode = pumpOf(step);

  if (on) {
    const cap = memory.caps?.[mode] ?? FRESH_CAP;

    return { memory, step: { ...step, limiter: { range: cap.range, value: cap.value } } };
  }

  const cap = { range: readStepValue(step, "range"), value: readStepValue(step, "cap") };
  const wasOffWhenLoaded = base != null && pumpOf(base) === mode && !isLimiterOn(base);

  return {
    memory: { ...memory, caps: remember(memory.caps, mode, cap) },
    step: wasOffWhenLoaded ? withStoredForm(step, base, "limiter") : { ...step, limiter: null },
  };
}

/**
 * Off omits `exit`, never writing 0, except that an exit that was off when loaded comes back in its
 * exact stored form, such as the Bridge's `exit: null`. A type brings back its last condition and
 * value.
 */
function setExit(
  step: ProfileStep,
  base: ProfileStep | undefined,
  memory: StepMemory,
  type: PumpAxis | null,
): EditResult {
  const exit = readExit(step);

  if ((exit?.type ?? null) === type) {
    return { memory, step };
  }

  const exits = exit
    ? remember(memory.exits, exit.type, { condition: exit.condition, value: exit.value })
    : memory.exits;
  const nextMemory = { ...memory, exits };

  if (!type) {
    const { exit: _omitted, ...rest } = step;
    const wasOffWhenLoaded = base != null && readExit(base) == null;

    return {
      memory: nextMemory,
      step: wasOffWhenLoaded ? withStoredForm(rest, base, "exit") : rest,
    };
  }

  const last = exits?.[type];

  return {
    memory: nextMemory,
    step: {
      ...step,
      exit: {
        condition: last?.condition ?? exit?.condition ?? "over",
        type,
        value: last?.value ?? FRESH_EXIT_VALUE,
      },
    },
  };
}

/** Sets the sensor or transition. Choosing the base's back restores its stored form. */
function setOption(
  step: ProfileStep,
  base: ProfileStep | undefined,
  key: "sensor" | "transition",
  value: string,
  read: (step: ProfileStep) => string,
) {
  if (read(step) === value) {
    return step;
  }

  return base && read(base) === value ? withStoredForm(step, base, key) : { ...step, [key]: value };
}

function remember<T>(
  map: Partial<Record<PumpAxis, T>> | undefined,
  axis: PumpAxis,
  value: T,
): Partial<Record<PumpAxis, T>> {
  return { ...map, [axis]: value };
}
