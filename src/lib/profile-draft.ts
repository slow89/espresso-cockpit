import {
  normalizeTitle,
  runsTheSame,
  sameProfile,
  type ActiveProfileLink,
  type ProfileLibrary,
} from "@/lib/profile-library";
import {
  readBeverageType,
  readProfileValue,
  type BeverageType,
  type ProfileFieldKey,
} from "@/lib/profile-settings";
import type { ProfileStep } from "@/lib/profile-step";
import {
  applyStepEdit,
  withStoredForm,
  type StepEdit,
  type StepMemory,
} from "@/lib/profile-step-edits";
import { getProfileTitle } from "@/lib/workflow-utils";
import type { ProfileRecord, WorkflowProfile } from "@/rest/types";

/** The profile fields the editor's text sheet changes. */
export type ProfileTextField = "author" | "notes" | "title";

/** What the text sheet is open on: a profile field, or a Step's name. */
export type SheetTarget =
  | { kind: "profile"; field: ProfileTextField }
  | { kind: "step-name"; stepKey: string };

type DraftOrigin =
  | { kind: "new"; source: null }
  | { kind: "edit" | "fork"; source: { recordId: string; title: string } };

export type ProfileDraft = DraftOrigin & {
  /** A Workflow-only copy has no visible record id to link it to. */
  workflowOnly?: boolean;
  base: WorkflowProfile;
  /** The complete profile as the Bridge returned it, with the operator's edits. */
  draft: WorkflowProfile;
  /** One stable key per draft Step, in order, so the selection and edits follow a Step. */
  stepKeys: string[];
  /** The key of each base Step, in base order. A draft key missing here is a Step the draft added. */
  baseStepKeys: string[];
  /** How many Step keys the draft has issued. It never goes down, so no key is ever issued twice. */
  stepKeysMinted: number;
  /** The Step the editor shows, so Resume lands where the operator left off. */
  selectedStepKey: string;
  /** What each Step remembers while the draft is open, by Step key. */
  stepMemory: Record<string, StepMemory>;
};

export type TitleProblem = { kind: "empty" } | { kind: "taken"; by: ProfileRecord };

export function isLoadedDraft(
  current: ProfileDraft,
  link: ActiveProfileLink,
  loaded: WorkflowProfile | undefined,
  removed?: ProfileRecord,
) {
  if (link.record) {
    return current.kind === "edit" && current.source.recordId === link.record.id;
  }

  if (current.kind === "edit") {
    return current.source.recordId === removed?.id;
  }

  return (
    link.status === "not-saved" &&
    current.workflowOnly === true &&
    normalizeTitle(current.base.title) === normalizeTitle(loaded?.title)
  );
}

export function openLoadedDraft(
  current: ProfileDraft | null,
  link: ActiveProfileLink,
  loaded: WorkflowProfile,
  removed?: ProfileRecord,
): ProfileDraft {
  if (link.record) {
    return openEditDraft(current, link.record, loaded);
  }

  if (
    current &&
    isLoadedDraft(current, link, loaded, removed) &&
    (hasUnsavedChanges(current) || sameProfile(current.base, loaded))
  ) {
    return current;
  }

  return removed
    ? openEditDraft(current, removed, loaded)
    : { ...seedDraft(loaded, { kind: "new", source: null }), workflowOnly: true };
}

export function openEditDraft(
  current: ProfileDraft | null,
  record: ProfileRecord,
  base = record.profile,
): ProfileDraft {
  if (
    current?.kind === "edit" &&
    current.source.recordId === record.id &&
    (hasUnsavedChanges(current) || sameProfile(current.base, base))
  ) {
    return current;
  }

  return seedDraft(base, {
    kind: "edit",
    source: { recordId: record.id, title: getProfileTitle(record.profile) },
  });
}

export function seedDraft(base: WorkflowProfile, origin: DraftOrigin): ProfileDraft {
  const stepKeys = createStepKeys(base.steps?.length ?? 0);

  return {
    ...origin,
    base,
    baseStepKeys: stepKeys,
    draft: base,
    selectedStepKey: stepKeys[0] ?? "",
    stepKeys,
    stepKeysMinted: stepKeys.length,
    stepMemory: {},
  };
}

export function createStepKeys(count: number) {
  return Array.from({ length: count }, (_, index) => `s${index + 1}`);
}

/** The selected Step's position. A key that's gone falls back to the first Step. */
export function getSelectedStepIndex(current: ProfileDraft) {
  return Math.max(0, current.stepKeys.indexOf(current.selectedStepKey));
}

export function selectStep(current: ProfileDraft, stepKey: string): ProfileDraft {
  return current.stepKeys.includes(stepKey) ? { ...current, selectedStepKey: stepKey } : current;
}

/**
 * Applies one edit to one Step. Every other value, in every Step, stays exactly as stored, and a
 * value returned to the base's comes back in the base's stored form.
 */
export function editStep(current: ProfileDraft, stepKey: string, edit: StepEdit): ProfileDraft {
  const step = current.draft.steps?.[current.stepKeys.indexOf(stepKey)];

  if (!step) {
    return current;
  }

  const memory = current.stepMemory[stepKey] ?? {};
  const result = applyStepEdit(step, findBaseStep(current, stepKey), memory, edit);
  const edited = updateStep(current, stepKey, () => result.step);

  return result.memory === memory
    ? edited
    : { ...edited, stepMemory: { ...current.stepMemory, [stepKey]: result.memory } };
}

/**
 * Sets a Step's name, trimmed. A blank name stays blank, and displays as "Step N". Typing the name
 * back restores the base's exact stored form, so an undone edit leaves nothing to save.
 */
export function editStepName(current: ProfileDraft, stepKey: string, name: string): ProfileDraft {
  const baseName = findBaseStep(current, stepKey)?.name;
  const nextName = name.trim();
  const storedBaseName = typeof baseName === "string" ? baseName : undefined;

  return updateStep(current, stepKey, (step) => ({
    ...step,
    name: nextName === (storedBaseName?.trim() ?? "") ? baseName : nextName,
  }));
}

/** The base's version of a draft Step, by key. A Step the draft added has none. */
function findBaseStep(current: ProfileDraft, stepKey: string): ProfileStep | undefined {
  return current.base.steps?.[current.baseStepKeys.indexOf(stepKey)];
}

function updateStep(
  current: ProfileDraft,
  stepKey: string,
  update: (step: ProfileStep) => ProfileStep,
): ProfileDraft {
  const index = current.stepKeys.indexOf(stepKey);
  const steps = current.draft.steps;

  if (!steps?.[index]) {
    return current;
  }

  return {
    ...current,
    draft: {
      ...current.draft,
      steps: steps.map((step, position) => (position === index ? update(step) : step)),
    },
  };
}

/**
 * Sets a text field. Typing a field back to what it was restores the base's exact stored form, so
 * an undone edit leaves no difference behind, even where the base had no value at all.
 */
export function editTextField(
  current: ProfileDraft,
  field: ProfileTextField,
  value: string,
): ProfileDraft {
  const baseValue = current.base[field];
  const nextValue = field === "title" ? value.trim() : value;
  const isBaseValue =
    field === "title" ? nextValue === (baseValue?.trim() ?? "") : nextValue === (baseValue ?? "");

  return {
    ...current,
    draft: { ...current.draft, [field]: isBaseValue ? baseValue : nextValue },
  };
}

/** Sets Tank preheat or Stop at volume. Moving back to the base's value restores its stored form. */
export function editProfileValue(
  current: ProfileDraft,
  field: ProfileFieldKey,
  value: number,
): ProfileDraft {
  const draft =
    readProfileValue(current.base, field) === value
      ? withStoredForm(current.draft, current.base, field)
      : { ...current.draft, [field]: value };

  return { ...current, draft };
}

export function editBeverageType(current: ProfileDraft, type: BeverageType): ProfileDraft {
  const draft =
    readBeverageType(current.base) === type
      ? withStoredForm(current.draft, current.base, "beverage_type")
      : { ...current.draft, beverage_type: type };

  return { ...current, draft };
}

/** Unsaved means the draft differs from its base. Key order and explicit nulls aren't changes. */
export function hasUnsavedChanges(current: ProfileDraft) {
  return !sameProfile(current.base, current.draft);
}

/**
 * The draft when it's waiting for the operator, which is only while it has unsaved changes. A clean
 * draft stays stored, but nothing flags it or guards it.
 */
export function getWaitingDraft(current: ProfileDraft | null) {
  return current && hasUnsavedChanges(current) ? current : null;
}

/**
 * Drops every unsaved change in one go: the draft goes back to its base, Steps it deleted come back
 * with their keys, and it forgets the rest. The selection stays on a Step that's still there.
 */
export function discardDraftChanges(current: ProfileDraft): ProfileDraft {
  const stepKeys = current.baseStepKeys;

  return {
    ...current,
    draft: current.base,
    selectedStepKey: stepKeys.includes(current.selectedStepKey)
      ? current.selectedStepKey
      : (stepKeys[0] ?? ""),
    stepKeys,
    stepMemory: {},
  };
}

/**
 * Moves the draft onto what a Save wrote, which is a new record after a Revision. The draft moves
 * too, unless it was edited while the save was in flight, in which case those edits stay unsaved on
 * top of the new base. The Bridge writes Steps in the order sent, so the base keys are the ones the
 * Save started from. A draft of another profile, opened while the save was in flight, is left alone.
 */
export function rebaseAfterSave(
  current: ProfileDraft,
  savedFrom: ProfileDraft,
  written: ProfileRecord,
): ProfileDraft {
  if (current.base !== savedFrom.base || current.source !== savedFrom.source) {
    return current;
  }

  return {
    ...current,
    workflowOnly: false,
    base: written.profile,
    baseStepKeys: savedFrom.stepKeys,
    draft: current.draft === savedFrom.draft ? written.profile : current.draft,
    kind: "edit",
    source: { recordId: written.id, title: getProfileTitle(written.profile) },
  };
}

export function trialProfile(current: ProfileDraft, source: ProfileRecord | undefined) {
  return current.kind === "edit" && source
    ? { ...current.draft, title: source.profile.title }
    : current.draft;
}

export function rebaseAfterTrial(
  current: ProfileDraft,
  tried: ProfileDraft,
  written: WorkflowProfile,
): ProfileDraft {
  if (current.base !== tried.base || current.source !== tried.source) {
    return current;
  }

  return {
    ...current,
    base: written,
    baseStepKeys: tried.stepKeys,
    workflowOnly: tried.kind !== "edit",
    // A rename only lands on Save. Keep it and any edits made during the write.
    draft:
      current.draft === tried.draft && tried.draft.title === written.title
        ? written
        : current.draft,
  };
}

export function getReplaceDraftQuestion(current: ProfileDraft | null, next: ProfileDraft) {
  if (!current || current === next || !hasUnsavedChanges(current)) {
    return null;
  }

  return `${getProfileTitle(current.draft)} has unsaved changes. Opening ${getProfileTitle(next.draft)} discards them.`;
}

/**
 * A title can't be empty, and can't take one another visible profile holds. Keeping the title the
 * profile already has is always allowed, even when another profile shares it. Clashes can't be
 * checked while `library` is null, before the Profile Library has been read.
 */
export function findTitleProblem(
  library: ProfileLibrary | null,
  current: ProfileDraft,
  title: string | null | undefined,
): TitleProblem | null {
  const normalized = normalizeTitle(title);

  if (!normalized) {
    return { kind: "empty" };
  }

  if (
    !library ||
    (current.kind === "edit" &&
      library.classOf(current.source.recordId) !== "removed" &&
      normalized === normalizeTitle(current.base.title))
  ) {
    return null;
  }

  const holder = library
    .visibleWithTitle(title)
    .find((record) => current.kind !== "edit" || record.id !== current.source.recordId);

  return holder ? { by: holder, kind: "taken" } : null;
}

export function describeTitleProblem(problem: TitleProblem) {
  return problem.kind === "empty"
    ? "a profile needs a title"
    : `another profile is titled ${getProfileTitle(problem.by.profile)}`;
}

/**
 * Why the title, author, and notes can't be edited, or null when they can. The Bridge refuses any
 * change to a Bundled Profile's stored profile, so these wait for a Revision. Until the Profile
 * Library has been read, nobody can say whether the source is Bundled, so they wait for that too.
 */
export function getTextFieldLock(library: ProfileLibrary | null, current: ProfileDraft) {
  if (current.kind !== "edit") {
    return null;
  }

  if (!library) {
    return "Title, author, and notes unlock once the Profile Library has been read";
  }

  const source = library.recordById(current.source.recordId);

  if (
    source?.isDefault &&
    library.classOf(source.id) !== "removed" &&
    runsTheSame(source.profile, current.draft)
  ) {
    return "A Bundled Profile's title, author, and notes unlock once something it runs has changed";
  }

  return null;
}
