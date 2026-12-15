import { describe, expect, it } from "vitest";

import type { ProfileRecord, WorkflowProfile } from "@/rest/types";

import { forkDraft, openNewDraft } from "./profile-creation";
import {
  discardDraftChanges,
  editTextField,
  hasUnsavedChanges,
  openEditDraft,
  type ProfileDraft,
} from "./profile-draft";
import { buildProfileLibrary, linkActiveProfile, REVISION_MARKER_KEY } from "./profile-library";
import { reconcileDraft } from "./profile-reconciliation";
import { getSaveDecision } from "./profile-save";
import { addStepAfter, deleteStep, moveStep } from "./profile-step-structure";

const fill = { pressure: 2, temperature: 92, limiter: null };
const pour = { pressure: 8, temperature: 93, limiter: { value: 3, range: 1 } };
const base = { title: "House", author: "Me", notes: "Morning", steps: [fill, pour] };
const house: ProfileRecord = { id: "house", profile: base, visibility: "visible" };
const clean = openEditDraft(null, house);
const dirty = editTextField(clean, "notes", "Mine");
const library = buildProfileLibrary([house], null);

function reconcile(current: ProfileDraft, loaded?: WorkflowProfile, records = [house]) {
  const profiles = buildProfileLibrary(records, null);
  return reconcileDraft(current, {
    library: profiles,
    link: linkActiveProfile(profiles, loaded),
    loaded,
  });
}

describe("changes outside the editor", () => {
  it("merges independent fields by key across a reorder, insertion and deletion", () => {
    const moved = moveStep(dirty, "s2", -1);
    const added = addStepAfter(moved, "s2");
    const edited = deleteStep(added, "s1")!.draft;
    const local = { ...pour, pressure: 9, limiter: { value: 4, range: 1 } };
    const extra = edited.draft.steps![1];
    const current = { ...edited, draft: { ...edited.draft, steps: [local, extra] } };
    const source = {
      ...base,
      author: undefined,
      extra: 5,
      steps: [fill, { ...pour, temperature: 94, limiter: { value: 3, range: 2 } }],
    };

    const result = reconcile(current, source);
    expect(result?.kind).toBe("merged");
    expect(result?.next).toMatchObject({
      base: source,
      stepKeys: ["s2", "s3"],
      selectedStepKey: "s3",
      draft: {
        notes: "Mine",
        extra: 5,
        steps: [{ ...local, temperature: 94, limiter: { value: 4, range: 2 } }, extra],
      },
    });
    expect(result?.next.draft.author).toBeUndefined();
    expect(discardDraftChanges(result!.next).draft).toEqual(source);
    expect(reconcile(result!.next, source)).toBeNull();
  });

  it("accepts equal edits and treats missing and null fields alike", () => {
    const source = { ...base, notes: "Mine", steps: [{ ...fill, limiter: undefined }, pour] };
    const result = reconcile(dirty, source);
    expect(result?.kind).toBe("merged");
    expect(hasUnsavedChanges(result!.next)).toBe(false);
    expect(reconcile(dirty, { ...source, notes: base.notes })).toBeNull();
  });

  it("offers both choices only for divergent edits, preserving independent changes on Keep", () => {
    const source = { ...base, notes: "Theirs", author: "Them" };
    const result = reconcile(dirty, source);
    if (result?.kind !== "conflict") throw Error("Expected competing notes");
    expect(result.startOver.draft).toEqual(source);
    expect(result.next.draft).toEqual({ ...source, notes: "Mine" });
    expect(result.next.base).toEqual(source);
    expect(reconcile(result.next, source)).toBeNull();
  });

  it("identifies the same Step field after a reorder, including a nested limiter change", () => {
    const mine = { ...pour, limiter: { value: 4, range: 1 } };
    const theirs = { ...pour, limiter: { value: 5, range: 2 } };
    const current = moveStep({ ...clean, draft: { ...base, steps: [fill, mine] } }, "s2", -1);
    const result = reconcile(current, { ...base, steps: [fill, theirs] });
    if (result?.kind !== "conflict") throw Error("Expected competing limiter values");
    expect(result.next.draft.steps).toEqual([{ ...mine, limiter: { value: 4, range: 2 } }, fill]);
    expect(result.startOver.draft.steps).toEqual([fill, theirs]);
  });

  it("reseeds clean drafts, but requires a choice for a changed Step count on dirty ones", () => {
    const source = { ...base, steps: [fill, pour, pour] };
    expect(reconcile(clean, source)).toMatchObject({
      kind: "reseeded",
      next: { draft: source, stepKeys: ["s1", "s2", "s3"] },
    });
    const current = addStepAfter(dirty, "s1");
    const result = reconcile(current, source);
    if (result?.kind !== "conflict") throw Error("Expected a Step-count conflict");
    expect(result.next.draft).toEqual(current.draft);
    expect(result.next.baseStepKeys).toEqual(["s1", "s2", "s4"]);
    expect(addStepAfter(result.next, "s1").selectedStepKey).toBe("s5");
    expect(discardDraftChanges(result.next).draft).toEqual(source);
    expect(reconcile(dirty, { ...base, steps: [fill] })?.kind).toBe("conflict");
  });

  it("follows the latest visible Revision across branches, never a Fork, and saves against it", () => {
    const revision = { ...house, metadata: { [REVISION_MARKER_KEY]: true }, parentId: house.id };
    const first = { ...revision, id: "old", createdAt: "2026-01-01" };
    const latest = {
      ...revision,
      id: "latest",
      createdAt: "2026-01-02",
      profile: { ...base, author: "New" },
    };
    const fork = { ...revision, id: "copy", metadata: {}, createdAt: "2026-01-03" };
    const records = [house, first, latest, fork];
    const next = reconcile(dirty, { title: "Other" }, records)!.next;
    expect(next.source?.recordId).toBe(latest.id);
    expect(next.draft).toEqual({ ...latest.profile, notes: "Mine" });
    expect(getSaveDecision(buildProfileLibrary(records, null), next)).toMatchObject({
      kind: "update-in-place",
      recordId: latest.id,
    });
  });

  it("switches from the Workflow to the library after replacement and leaves New and removed drafts alone", () => {
    const source = { ...base, author: "Workflow" };
    const next = reconcile(dirty, source)!.next;
    expect(next.draft.author).toBe("Workflow");
    expect(reconcile(next, { title: "Other" })?.next.draft).toEqual(dirty.draft);
    expect(reconcile(openNewDraft(library), source)).toBeNull();
    expect(reconcile(dirty, undefined, [{ ...house, visibility: "deleted" }])).toBeNull();
    expect(reconcile(forkDraft(dirty, library), source)).toBeNull();
  });
});
