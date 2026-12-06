import {
  canonicalize,
  normalizeTitle,
  runsTheSame,
  type ProfileLibrary,
} from "@/lib/profile-library";
import { getProfileTitle } from "@/lib/workflow-utils";
import type { ProfileRecord, WorkflowProfile } from "@/rest/types";

/** The profile fields the editor's text sheet changes. */
export type ProfileTextField = "author" | "notes" | "title";

/**
 * The one Profile Draft, as the tablet stores it. Later tickets add New and Fork drafts, and the
 * per-Step state the Step editor needs.
 */
export type ProfileDraft = {
  kind: "edit";
  source: { recordId: string; title: string };
  /** What the draft was seeded from, or what Save last wrote. */
  base: WorkflowProfile;
  /** The complete profile as the Bridge returned it, with the operator's edits. */
  draft: WorkflowProfile;
};

export type TitleProblem = { kind: "empty" } | { kind: "taken"; by: ProfileRecord };

export type SaveDecision =
  | { kind: "blocked"; reason: string }
  | { kind: "update-in-place"; profile: WorkflowProfile; recordId: string };

/** Seeds a draft from a library record, or resumes the waiting one if it's of the same record. */
export function openEditDraft(current: ProfileDraft | null, record: ProfileRecord): ProfileDraft {
  if (current?.source.recordId === record.id) {
    return current;
  }

  return {
    base: record.profile,
    draft: record.profile,
    kind: "edit",
    source: { recordId: record.id, title: getProfileTitle(record.profile) },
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

/** Unsaved means the draft differs from its base. Key order and explicit nulls aren't changes. */
export function hasUnsavedChanges(current: ProfileDraft) {
  return JSON.stringify(canonicalize(current.base)) !== JSON.stringify(canonicalize(current.draft));
}

/**
 * The draft when it's waiting for the operator, which is only while it has unsaved changes. A clean
 * draft stays stored, but nothing flags it or guards it.
 */
export function getWaitingDraft(current: ProfileDraft | null) {
  return current && hasUnsavedChanges(current) ? current : null;
}

/** Drops every unsaved change in one go: the draft goes back to its base. */
export function discardDraftChanges(current: ProfileDraft): ProfileDraft {
  return { ...current, draft: current.base };
}

/**
 * What to ask before opening `record` in the editor, or null when it can open straight away. Only a
 * waiting draft of another profile is guarded, since opening the same one resumes its draft.
 */
export function getReplaceDraftQuestion(current: ProfileDraft | null, record: ProfileRecord) {
  const waiting = getWaitingDraft(current);

  if (!waiting || waiting.source.recordId === record.id) {
    return null;
  }

  return `${getProfileTitle(waiting.draft)} has unsaved changes. Opening ${getProfileTitle(record.profile)} discards them.`;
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

  if (!library || normalized === normalizeTitle(current.base.title)) {
    return null;
  }

  const holder = library.visible.find(
    (record) =>
      record.id !== current.source.recordId && normalizeTitle(record.profile.title) === normalized,
  );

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
  if (!library) {
    return "Title, author, and notes unlock once the Profile Library has been read";
  }

  const source = library.recordById(current.source.recordId);

  if (source?.isDefault && runsTheSame(current.base, current.draft)) {
    return "A Bundled Profile's title, author, and notes unlock once something it runs has changed";
  }

  return null;
}

/** `library` is null until the Profile Library has been read, since titles can't be checked. */
export function getSaveDecision(
  library: ProfileLibrary | null,
  current: ProfileDraft,
): SaveDecision {
  if (!hasUnsavedChanges(current)) {
    return { kind: "blocked", reason: "Save: nothing has changed" };
  }

  if (!library) {
    return { kind: "blocked", reason: "Save: waiting for the Profile Library" };
  }

  const titleProblem = findTitleProblem(library, current, current.draft.title);

  if (titleProblem) {
    return { kind: "blocked", reason: `Save: ${describeTitleProblem(titleProblem)}` };
  }

  // A PUT that changes what the machine runs moves the record to a new id and orphans its
  // children, so it's never sent. Ticket 04 saves these as a Profile Revision instead.
  if (!runsTheSame(current.base, current.draft)) {
    return { kind: "blocked", reason: "Save: changes to how the profile runs can't be saved yet" };
  }

  // The fields lock on a Bundled Profile, but a draft edited before that was known still can't be
  // written in place: the Bridge would refuse it.
  if (library.recordById(current.source.recordId)?.isDefault) {
    return { kind: "blocked", reason: "Save: a Bundled Profile's text can't change on its own" };
  }

  return {
    kind: "update-in-place",
    profile: { ...current.draft, title: current.draft.title?.trim() },
    recordId: current.source.recordId,
  };
}
