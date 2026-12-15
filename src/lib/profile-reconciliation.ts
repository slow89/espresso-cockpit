import {
  discardDraftChanges,
  hasUnsavedChanges,
  isLoadedDraft,
  type ProfileDraft,
} from "@/lib/profile-draft";
import {
  canonicalize,
  collectRevisions,
  findRevisionRoot,
  getCreatedAtMs,
  removedLoadedRecord,
  sameProfile,
  type ActiveProfileLink,
  type ProfileLibrary,
} from "@/lib/profile-library";
import { withStoredForm } from "@/lib/profile-step-edits";
import { getProfileTitle } from "@/lib/workflow-utils";
import type { WorkflowProfile } from "@/rest/types";

type SourceView = { library: ProfileLibrary; link: ActiveProfileLink; loaded?: WorkflowProfile };

export type Reconciliation =
  | { kind: "reseeded" | "merged"; next: ProfileDraft }
  | { kind: "conflict"; next: ProfileDraft; startOver: ProfileDraft };

function readSource(current: ProfileDraft, { library, link, loaded }: SourceView) {
  if (link.status === "unknown") return null;
  if (loaded && isLoadedDraft(current, link, loaded, removedLoadedRecord(library, link, loaded))) {
    return { draft: current, profile: loaded };
  }
  if (current.kind === "new") return null;

  const record = library.recordById(current.source.recordId);
  if (!record) return null;

  const latest = collectRevisions(library, findRevisionRoot(library, record))
    .filter((version) => library.classOf(version.id) === "visible")
    .sort((a, b) => getCreatedAtMs(b) - getCreatedAtMs(a))[0];
  if (!latest) return null;

  const source = { recordId: latest.id, title: getProfileTitle(latest.profile) };
  // A copy has its own title from the moment it opens.
  const profile =
    current.kind === "fork"
      ? { ...latest.profile, title: current.base.title }
      : latest.id === link.record?.id && loaded
        ? loaded
        : latest.profile;
  return { draft: { ...current, source }, profile };
}

/** A conflict's next draft keeps our side of overlaps and takes independent changes from theirs. */
export function reconcileDraft(current: ProfileDraft, view: SourceView): Reconciliation | null {
  const external = readSource(current, view);
  if (!external) return null;
  const { draft: linked, profile } = external;
  if (linked.source?.recordId === current.source?.recordId && sameProfile(current.base, profile)) {
    return null;
  }

  const count = profile.steps?.length ?? 0;
  const changedCount = count !== current.baseStepKeys.length;
  const baseStepKeys = current.baseStepKeys.slice(0, count);
  let stepKeysMinted = current.stepKeysMinted;
  while (baseStepKeys.length < count) baseStepKeys.push(`s${++stepKeysMinted}`);
  const rebased: ProfileDraft = {
    ...linked,
    base: profile,
    baseStepKeys,
    stepKeysMinted,
  };
  if (!hasUnsavedChanges(current)) return { kind: "reseeded", next: discardDraftChanges(rebased) };

  let conflict = changedCount;

  function mergeFields<T extends Record<string, unknown>>(base: T, mine: T, theirs: T): T {
    let merged = mine;
    for (const key of new Set([...Object.keys(base), ...Object.keys(theirs)])) {
      const before = base[key];
      const left = mine[key];
      const right = theirs[key];
      if (equal(before, right) || equal(left, right)) continue;
      if (equal(before, left)) {
        merged = withStoredForm(merged, theirs, key);
      } else if (isObject(before) && isObject(left) && isObject(right)) {
        merged = { ...merged, [key]: mergeFields(before, left, right) };
      } else {
        conflict = true;
      }
    }
    return merged;
  }

  const { steps: original, ...base } = current.base;
  const { steps: local, ...mine } = current.draft;
  const { steps: remote, ...theirs } = profile;
  const draft = mergeFields(base, mine, theirs);
  // Only the draft can reorder Steps. If the source changed length we can't pair them safely.
  const steps = changedCount
    ? local
    : local?.map((step, index) => {
        const position = current.baseStepKeys.indexOf(current.stepKeys[index]);
        const before = original?.[position];
        const after = remote?.[position];
        return before && after ? mergeFields(before, step, after) : step;
      });
  const next = { ...rebased, draft: { ...draft, steps } };
  return conflict
    ? { kind: "conflict", next, startOver: discardDraftChanges(rebased) }
    : { kind: "merged", next };
}

function equal(left: unknown, right: unknown) {
  return (
    left === right ||
    JSON.stringify(canonicalize(left ?? null)) === JSON.stringify(canonicalize(right ?? null))
  );
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}
