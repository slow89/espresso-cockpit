import { describeTitleProblem, findTitleProblem, type ProfileDraft } from "@/lib/profile-draft";
import { findBlockingProblem } from "@/lib/profile-flags";
import { formatHistoryTime } from "@/lib/profile-history";
import {
  collectRevisions,
  findRevisionRoot,
  REVISION_MARKER_KEY,
  runsTheSame,
  sameProfile,
  type ProfileLibrary,
} from "@/lib/profile-library";
import { getProfileTitle } from "@/lib/workflow-utils";
import type { ProfileRecord, WorkflowProfile } from "@/rest/types";

/** A `POST` to the library. Only Revisions carry the revision marker. */
export type CreateProfileRequest = {
  metadata: Record<string, unknown>;
  parentId: string | null;
  profile: WorkflowProfile;
};

export type SaveDecision =
  | { kind: "blocked"; reason: string }
  | { kind: "update-in-place"; profile: WorkflowProfile; recordId: string }
  | { kind: "create-profile"; request: CreateProfileRequest }
  | {
      kind: "create-fork" | "create-revision";
      request: CreateProfileRequest & { parentId: string };
    };

/**
 * What an existing record a `POST` landed on is to the draft: a visible profile, an earlier version
 * of this one, or a profile that was removed (hidden, deleted, or replaced in another lineage).
 */
export type SaveCollision = {
  kind: "visible" | "earlier-version" | "removed";
  record: ProfileRecord;
};

/**
 * `library` is null until the Profile Library has been read, since titles can't be checked. A value
 * the machine would wrap blocks Save first, since it has to be fixed whatever else changes.
 */
export function getSaveDecision(
  library: ProfileLibrary | null,
  current: ProfileDraft,
): SaveDecision {
  const blockingProblem = findBlockingProblem(current.draft);

  if (blockingProblem) {
    return { kind: "blocked", reason: `Save: ${blockingProblem}` };
  }

  const saved = library?.recordById(current.source?.recordId)?.profile ?? current.base;
  if (
    current.kind === "edit" &&
    library?.classOf(current.source.recordId) !== "removed" &&
    sameProfile(saved, current.draft)
  ) {
    return { kind: "blocked", reason: "Save: nothing has changed" };
  }

  if (!library) {
    return { kind: "blocked", reason: "Save: waiting for the Profile Library" };
  }

  const titleProblem = findTitleProblem(library, current, current.draft.title);

  if (titleProblem) {
    return { kind: "blocked", reason: `Save: ${describeTitleProblem(titleProblem)}` };
  }

  const profile = { ...current.draft, title: current.draft.title?.trim() };

  if (current.kind === "new") {
    return { kind: "create-profile", request: { metadata: {}, parentId: null, profile } };
  }

  if (current.kind === "fork" && runsTheSame(saved, current.draft)) {
    return { kind: "blocked", reason: "A copy must change how the profile runs" };
  }

  if (current.kind === "fork" || library.classOf(current.source.recordId) === "removed") {
    return {
      kind: "create-fork",
      request: { metadata: {}, parentId: current.source.recordId, profile },
    };
  }

  // A PUT that changes what the machine runs moves the record to a new id and orphans its
  // children, so these always make a new record and hide the source.
  if (!runsTheSame(saved, current.draft)) {
    return {
      kind: "create-revision",
      request: {
        metadata: { [REVISION_MARKER_KEY]: true },
        parentId: current.source.recordId,
        profile,
      },
    };
  }

  // The fields lock on a Bundled Profile, but a draft edited before that was known still can't be
  // written in place: the Bridge would refuse it.
  if (library.recordById(current.source.recordId)?.isDefault) {
    return { kind: "blocked", reason: "Save: a Bundled Profile's text can't change on its own" };
  }

  return { kind: "update-in-place", profile, recordId: current.source.recordId };
}

/**
 * Reads a `POST`'s response. The Bridge answers 201 even when it dedups, returning the existing
 * record unchanged, so a record that was already in the library, is Bundled or not visible, or
 * doesn't carry the title and parent that were sent means nothing was written.
 */
export function readCreateResponse(
  library: ProfileLibrary,
  request: CreateProfileRequest,
  returned: ProfileRecord,
): SaveCollision | null {
  const isNewRecord =
    !library.recordById(returned.id) &&
    !returned.isDefault &&
    isVisible(returned) &&
    returned.profile.title === request.profile.title &&
    (returned.parentId ?? null) === request.parentId;

  if (isNewRecord) {
    return null;
  }

  return { kind: classifyCollision(library, request.parentId, returned), record: returned };
}

function classifyCollision(
  library: ProfileLibrary,
  sourceId: string | null,
  returned: ProfileRecord,
): SaveCollision["kind"] {
  if (isVisible(returned)) {
    return "visible";
  }

  const source = library.recordById(sourceId);
  const isEarlierVersion =
    library.classOf(returned.id) === "superseded" &&
    source != null &&
    collectRevisions(library, findRevisionRoot(library, source)).some(
      (version) => version.id === returned.id,
    );

  return isEarlierVersion ? "earlier-version" : "removed";
}

/** A record with no visibility is visible, as the Library reads it. */
function isVisible(record: ProfileRecord) {
  return (record.visibility ?? "visible") === "visible";
}

export function describeCollision(collision: SaveCollision) {
  const title = getProfileTitle(collision.record.profile);

  switch (collision.kind) {
    case "visible":
      return `Identical to ${title}`;
    case "earlier-version":
      return `Same as the version from ${formatHistoryTime(collision.record.createdAt)}`;
    case "removed":
      return `Identical to ${title} (deleted)`;
  }
}
