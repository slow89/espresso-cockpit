import { getSelectedStepIndex, type ProfileDraft } from "@/lib/profile-draft";
import { MAX_STEPS, readPreinfusionBoundary } from "@/lib/profile-settings";
import { getStepName, pumpOf, sensorOf, type ProfileStep } from "@/lib/profile-step";
import { withStoredForm, type StepMemory } from "@/lib/profile-step-edits";
import type { WorkflowProfile } from "@/rest/types";

export type StepListAction = "addAfter" | "duplicate" | "moveUp" | "moveDown" | "delete";

/** What Undo needs to put a deleted Step back exactly as it was. */
export type StepDeletion = {
  key: string;
  index: number;
  step: ProfileStep;
  memory?: StepMemory;
  wasPreinfusion: boolean;
  /** The draft's keys right after the delete. Undo works only while they're unchanged. */
  keysAfter: string[];
  /** The Step's name as the list showed it. */
  label: string;
};

export type StepToolbar = {
  disabled: Record<StepListAction, boolean>;
  /** Why buttons are disabled, shown under them. Move needs none at the ends of the list. */
  reasons: string[];
};

/** Where the Preinfusion | Pour divider sits: before the Step at `position`. */
export type StepDivider = { canMoveDown: boolean; canMoveUp: boolean; position: number };

type InsertedStep = Pick<StepDeletion, "index" | "key" | "memory" | "step">;

const ALL_DISABLED: StepToolbar["disabled"] = {
  addAfter: true,
  delete: true,
  duplicate: true,
  moveDown: true,
  moveUp: true,
};

/**
 * Adds a Step after `stepKey` and selects it, in the Bridge's own stored form. It copies the pump
 * mode, target, temperature, and sensor exactly as stored, and starts with a fast transition, 10 s,
 * nothing else on, and a blank name. Its pump modes remember nothing yet.
 */
export function addStepAfter(current: ProfileDraft, stepKey: string): ProfileDraft {
  const index = current.stepKeys.indexOf(stepKey);
  const step = current.draft.steps?.[index];

  if (!step || !hasRoomForStep(current)) {
    return current;
  }

  const pump = pumpOf(step);

  return insertNewStep(current, index + 1, {
    exit: null,
    limiter: null,
    name: "",
    pump,
    [pump]: step[pump],
    seconds: 10,
    sensor: sensorOf(step),
    temperature: step.temperature,
    transition: "fast",
    volume: 0,
    weight: null,
  });
}

/** Adds an exact copy of a Step after it, with what it remembers, and selects the copy. */
export function duplicateStep(current: ProfileDraft, stepKey: string): ProfileDraft {
  const index = current.stepKeys.indexOf(stepKey);
  const step = current.draft.steps?.[index];

  if (!step || !hasRoomForStep(current)) {
    return current;
  }

  return insertNewStep(current, index + 1, step, current.stepMemory[stepKey]);
}

/**
 * Swaps a Step with its neighbour. Where preinfusion ends stays put, so a Step that crosses the
 * divider changes sides.
 */
export function moveStep(current: ProfileDraft, stepKey: string, by: -1 | 1): ProfileDraft {
  const steps = current.draft.steps ?? [];
  const index = current.stepKeys.indexOf(stepKey);
  const target = index + by;

  if (index < 0 || target < 0 || target >= steps.length) {
    return current;
  }

  return {
    ...current,
    draft: { ...current.draft, steps: swap(steps, index, target) },
    stepKeys: swap(current.stepKeys, index, target),
  };
}

/**
 * Removes a Step and selects the one that takes its place, else the one before. A Preinfusion
 * Step takes preinfusion down by one. Null when it's the last Step left.
 */
export function deleteStep(
  current: ProfileDraft,
  stepKey: string,
): { deletion: StepDeletion; draft: ProfileDraft } | null {
  const steps = current.draft.steps ?? [];
  const index = current.stepKeys.indexOf(stepKey);
  const step = steps[index];

  if (!step || steps.length <= 1) {
    return null;
  }

  const wasPreinfusion = index < readPreinfusionBoundary(current.draft);
  const stepKeys = removeAt(current.stepKeys, index);
  const { [stepKey]: memory, ...stepMemory } = current.stepMemory;
  const draft = { ...current.draft, steps: removeAt(steps, index) };

  return {
    deletion: {
      index,
      key: stepKey,
      keysAfter: stepKeys,
      label: getStepName(step, index),
      memory,
      step,
      wasPreinfusion,
    },
    draft: {
      ...current,
      draft: shiftBoundary(current, draft, wasPreinfusion ? -1 : 0),
      selectedStepKey: stepKeys[index] ?? stepKeys[index - 1] ?? "",
      stepKeys,
      stepMemory,
    },
  };
}

/**
 * Puts a deleted Step back where it was, with its key and what it remembered, and selects it.
 * Edits, selections, divider moves, and Saves since the delete stay. Null once the Steps have
 * changed, which includes a second Undo.
 */
export function restoreDeletedStep(
  current: ProfileDraft,
  deletion: StepDeletion,
): ProfileDraft | null {
  const { keysAfter } = deletion;
  const isUnchanged =
    current.stepKeys.length === keysAfter.length &&
    current.stepKeys.every((key, index) => key === keysAfter[index]);

  return isUnchanged ? insertStep(current, deletion, deletion.wasPreinfusion) : null;
}

/** Moves where preinfusion ends by one Step, from where the divider is drawn. */
export function moveDivider(current: ProfileDraft, by: -1 | 1): ProfileDraft {
  const { divider } = getStepLayout(current);

  if (!(by < 0 ? divider.canMoveUp : divider.canMoveDown)) {
    return current;
  }

  return { ...current, draft: writeBoundary(current, current.draft, divider.position + by) };
}

/**
 * Where the Preinfusion | Pour divider sits: before the Step at `position`, so 0 is above Step 1
 * and the Step count is below the last. A stored value past the last Step, or between two, draws
 * at the nearest place it can.
 */
export function getStepLayout(current: ProfileDraft): { divider: StepDivider } {
  const count = current.draft.steps?.length ?? 0;
  const boundary = Math.ceil(readPreinfusionBoundary(current.draft));
  const position = Math.min(Math.max(boundary, 0), count);

  return { divider: { canMoveDown: position < count, canMoveUp: position > 0, position } };
}

/** Which of the Step list's buttons work on the selected Step, and why the others don't. */
export function getStepToolbar(current: ProfileDraft, isStepShown: boolean): StepToolbar {
  const count = current.draft.steps?.length ?? 0;

  if (!isStepShown || count === 0) {
    return { disabled: ALL_DISABLED, reasons: ["Choose a Step to change the list"] };
  }

  const index = getSelectedStepIndex(current);
  const isFull = count >= MAX_STEPS;
  const isLastStep = count === 1;

  return {
    disabled: {
      addAfter: isFull,
      delete: isLastStep,
      duplicate: isFull,
      moveDown: index === count - 1,
      moveUp: index === 0,
    },
    reasons: [
      ...(isFull ? [`A profile holds at most ${MAX_STEPS} Steps`] : []),
      ...(isLastStep ? ["A profile needs at least one Step"] : []),
    ],
  };
}

function hasRoomForStep(current: ProfileDraft) {
  return (current.draft.steps?.length ?? 0) < MAX_STEPS;
}

/**
 * Inserts a Step under a key never issued before, so Undo can't bring back a key that's taken. One
 * inserted at or before where preinfusion ends joins Preinfusion.
 */
function insertNewStep(
  current: ProfileDraft,
  index: number,
  step: ProfileStep,
  memory?: StepMemory,
) {
  const stepKeysMinted = current.stepKeysMinted + 1;

  return insertStep(
    { ...current, stepKeysMinted },
    { index, key: `s${stepKeysMinted}`, memory, step },
    index <= readPreinfusionBoundary(current.draft),
  );
}

function insertStep(
  current: ProfileDraft,
  { index, key, memory, step }: InsertedStep,
  joinsPreinfusion: boolean,
): ProfileDraft {
  const draft = { ...current.draft, steps: insertAt(current.draft.steps ?? [], index, step) };

  return {
    ...current,
    draft: shiftBoundary(current, draft, joinsPreinfusion ? 1 : 0),
    selectedStepKey: key,
    stepKeys: insertAt(current.stepKeys, index, key),
    stepMemory: memory ? { ...current.stepMemory, [key]: memory } : current.stepMemory,
  };
}

/**
 * Moves where preinfusion ends by `by` Steps, never clamping it. No move leaves the stored value
 * exactly as it is, even a missing one.
 */
function shiftBoundary(current: ProfileDraft, draft: WorkflowProfile, by: number) {
  return by === 0 ? draft : writeBoundary(current, draft, readPreinfusionBoundary(draft) + by);
}

/** A boundary back at the base's value comes back in the base's stored form. */
function writeBoundary(current: ProfileDraft, draft: WorkflowProfile, value: number) {
  return readPreinfusionBoundary(current.base) === value
    ? withStoredForm(draft, current.base, "target_volume_count_start")
    : { ...draft, target_volume_count_start: value };
}

function insertAt<T>(list: readonly T[], index: number, item: T) {
  return [...list.slice(0, index), item, ...list.slice(index)];
}

function removeAt<T>(list: readonly T[], index: number) {
  return [...list.slice(0, index), ...list.slice(index + 1)];
}

function swap<T>(list: readonly T[], from: number, to: number) {
  const swapped = [...list];

  swapped[from] = list[to];
  swapped[to] = list[from];

  return swapped;
}
