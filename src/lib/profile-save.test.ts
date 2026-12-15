import { describe, expect, it } from "vitest";

import type { ProfileRecord, WorkflowProfile } from "@/rest/types";

import { forkDraft, openNewDraft } from "./profile-creation";
import {
  editStepName,
  editStep,
  editTextField,
  openEditDraft,
  type ProfileDraft,
  type ProfileTextField,
} from "./profile-draft";
import { buildProfileLibrary, REVISION_MARKER_KEY } from "./profile-library";
import { describeCollision, getSaveDecision, readCreateResponse } from "./profile-save";

const steps = [
  { exit: null, flow: 2, name: "Fill", pressure: 3, seconds: 5, temperature: 93 },
  { flow: 2.2, name: "Pour", pressure: 8.5, seconds: 20, temperature: 93 },
];

function profile(overrides: Partial<WorkflowProfile> = {}): WorkflowProfile {
  return {
    author: "Decent",
    beverage_type: "espresso",
    legacy_field: "kept as the Bridge returned it",
    notes: "House notes.",
    steps,
    target_weight: 36,
    title: "House",
    version: "2",
    ...overrides,
  };
}

function record(id: string, overrides: Partial<ProfileRecord> = {}): ProfileRecord {
  return {
    createdAt: "2026-10-01T08:00:00.000Z",
    id,
    isDefault: false,
    metadata: {},
    profile: profile({ title: id }),
    visibility: "visible",
    ...overrides,
  };
}

const house = record("house", { profile: profile() });

function draftOf(source: ProfileRecord = house) {
  return openEditDraft(null, source);
}

function edit(current: ProfileDraft, edits: Array<[ProfileTextField, string]>) {
  return edits.reduce((next, [field, value]) => editTextField(next, field, value), current);
}

/** Pour one degree cooler: a change to what the machine runs. */
function cooler(current: ProfileDraft = draftOf()) {
  return editStep(current, "s2", { field: "temperature", kind: "value", value: 92 });
}

describe("Bundled Profiles", () => {
  const bundled = record("bundled", { isDefault: true, profile: profile({ title: "Londonium" }) });
  const library = buildProfileLibrary([house, bundled], []);

  it("never saves a Bundled Profile's text in place, even when edited before the lock", () => {
    expect(getSaveDecision(library, edit(draftOf(bundled), [["notes", "x"]]))).toEqual({
      kind: "blocked",
      reason: "Save: a Bundled Profile's text can't change on its own",
    });
  });

  it("save a change to what they run as a Revision, the same way", () => {
    expect(getSaveDecision(library, cooler(draftOf(bundled)))).toMatchObject({
      kind: "create-revision",
      request: { metadata: { [REVISION_MARKER_KEY]: true }, parentId: "bundled" },
    });
  });
});

describe("what Save does", () => {
  it("forks a removed source for any edit and reconnects the same draft after Restore", () => {
    const removed = buildProfileLibrary([{ ...house, visibility: "deleted" }], []);
    const restored = buildProfileLibrary([house], []);
    const renamed = edit(draftOf(), [["title", "House 2"]]);

    for (const draft of [renamed, cooler()]) {
      expect(getSaveDecision(removed, draft)).toEqual({
        kind: "create-fork",
        request: { metadata: {}, parentId: house.id, profile: draft.draft },
      });
    }
    expect(getSaveDecision(restored, renamed).kind).toBe("update-in-place");
    expect(getSaveDecision(restored, cooler()).kind).toBe("create-revision");
  });

  const turbo = record("turbo", { profile: profile({ title: "Turbo" }) });
  const library = buildProfileLibrary([house, turbo], []);

  it("is blocked on a clean draft", () => {
    expect(getSaveDecision(library, draftOf())).toEqual({
      kind: "blocked",
      reason: "Save: nothing has changed",
    });
  });

  it("is blocked by a value the machine would wrap, with the reason, before anything else", () => {
    const wrapping = record("wrapping", {
      profile: profile({ steps: [steps[0]!, { ...steps[1]!, temperature: 130 }] }),
    });

    expect(getSaveDecision(library, draftOf(wrapping))).toEqual({
      kind: "blocked",
      reason: "Save: Pour's temperature runs as 2 °C",
    });
  });

  it("allows saving with a warning", () => {
    const hot = editStep(draftOf(), "s2", { field: "temperature", kind: "value", value: 92 });
    const warned = { ...hot, draft: { ...hot.draft, tank_temperature: 60 } };

    expect(getSaveDecision(library, warned).kind).toBe("create-revision");
  });

  it("is blocked on an undone edit", () => {
    const undone = edit(draftOf(), [
      ["author", "Sam"],
      ["author", "Decent"],
    ]);

    expect(getSaveDecision(library, undone)).toMatchObject({ kind: "blocked" });
  });

  it("waits for the Profile Library before checking titles", () => {
    expect(getSaveDecision(null, edit(draftOf(), [["notes", "x"]]))).toEqual({
      kind: "blocked",
      reason: "Save: waiting for the Profile Library",
    });
  });

  it("is blocked by a title clash it would create", () => {
    expect(getSaveDecision(library, edit(draftOf(), [["title", "TURBO"]]))).toEqual({
      kind: "blocked",
      reason: "Save: another profile is titled Turbo",
    });
  });

  it("is blocked by an empty stored title", () => {
    const untitled = record("untitled", { profile: profile({ title: "" }) });

    expect(
      getSaveDecision(
        buildProfileLibrary([untitled], []),
        edit(draftOf(untitled), [["notes", "x"]]),
      ),
    ).toEqual({ kind: "blocked", reason: "Save: a profile needs a title" });
  });

  it("updates in place with the complete profile and the title trimmed", () => {
    const edited = edit(draftOf(), [
      ["title", "  House espresso  "],
      ["author", "Sam"],
      ["notes", "Grind finer.  "],
    ]);

    expect(getSaveDecision(library, edited)).toEqual({
      kind: "update-in-place",
      profile: {
        ...house.profile,
        author: "Sam",
        notes: "Grind finer.  ",
        title: "House espresso",
      },
      recordId: "house",
    });
  });

  it("trims a stored title even when only the notes changed", () => {
    const spaced = record("spaced", { profile: profile({ title: " House " }) });
    const decision = getSaveDecision(
      buildProfileLibrary([spaced], []),
      edit(draftOf(spaced), [["notes", "x"]]),
    );

    expect(decision).toMatchObject({ kind: "update-in-place", profile: { title: "House" } });
  });
});

describe("New and Fork drafts", () => {
  const bundled = record("bundled", {
    isDefault: true,
    metadata: { "another.app": true },
    profile: profile({ title: "Londonium" }),
  });
  const library = buildProfileLibrary([house, bundled], []);

  it("can save a fresh New profile without a parent or revision marker", () => {
    const fresh = openNewDraft(library);

    expect(getSaveDecision(library, fresh)).toEqual({
      kind: "create-profile",
      request: { metadata: {}, parentId: null, profile: fresh.draft },
    });
  });

  it("blocks an exact copy, text-only changes, and an undone Step change", () => {
    const copy = forkDraft(draftOf(bundled), library);
    const renamed = edit(copy, [
      ["title", "My Londonium"],
      ["author", "Sam"],
      ["notes", "Try this."],
    ]);
    const undone = editStep(cooler(renamed), "s2", {
      field: "temperature",
      kind: "value",
      value: 93,
    });

    for (const current of [copy, renamed, undone]) {
      expect(getSaveDecision(library, current)).toEqual({
        kind: "blocked",
        reason: "A copy must change how the profile runs",
      });
    }
  });

  it("saves edits made before Save as new as a Fork of the Bundled Profile", () => {
    const copy = forkDraft(cooler(draftOf(bundled)), library);

    expect(getSaveDecision(library, copy)).toEqual({
      kind: "create-fork",
      request: {
        metadata: {},
        parentId: "bundled",
        profile: profile({
          steps: [steps[0], { ...steps[1], temperature: 92 }],
          title: "Londonium copy",
        }),
      },
    });
  });

  it("blocks a visible title, including a Fork's own source title", () => {
    for (const current of [openNewDraft(library), cooler(forkDraft(draftOf(), library))]) {
      expect(getSaveDecision(library, editTextField(current, "title", " HOUSE "))).toEqual({
        kind: "blocked",
        reason: "Save: another profile is titled House",
      });
    }
  });
});

describe("a Profile Revision", () => {
  const turbo = record("turbo", { profile: profile({ title: "Turbo" }) });
  const library = buildProfileLibrary([house, turbo], []);

  it("is what Save does to a change in what the machine runs", () => {
    const changed = cooler();

    expect(getSaveDecision(library, changed)).toEqual({
      kind: "create-revision",
      request: {
        metadata: { [REVISION_MARKER_KEY]: true },
        parentId: "house",
        profile: changed.draft,
      },
    });
  });

  it("holds only the marker in its metadata, whatever the source carries", () => {
    const tagged = record("tagged", {
      metadata: { "another.app": { shelf: "top" } },
      profile: profile({ title: "Tagged" }),
    });
    const decision = getSaveDecision(buildProfileLibrary([tagged], []), cooler(draftOf(tagged)));

    expect(decision).toMatchObject({ request: { metadata: { [REVISION_MARKER_KEY]: true } } });
    expect(decision.kind === "create-revision" && Object.keys(decision.request.metadata)).toEqual([
      REVISION_MARKER_KEY,
    ]);
  });

  it("carries the title over, or the rename, trimmed, with the rest of the edits", () => {
    const renamed = edit(cooler(), [
      ["title", " House espresso "],
      ["notes", "Cooler pour."],
    ]);

    expect(getSaveDecision(library, renamed)).toMatchObject({
      request: { profile: { notes: "Cooler pour.", title: "House espresso" } },
    });
  });

  it("counts a renamed Step as a change to what the machine runs", () => {
    expect(getSaveDecision(library, editStepName(draftOf(), "s1", "Bloom"))).toMatchObject({
      kind: "create-revision",
    });
  });

  it("isn't made by an edit that was undone", () => {
    const undone = editStep(cooler(), "s2", { field: "temperature", kind: "value", value: 93 });

    expect(getSaveDecision(library, undone)).toEqual({
      kind: "blocked",
      reason: "Save: nothing has changed",
    });
  });

  it("is still blocked by a title clash it would create", () => {
    expect(getSaveDecision(library, edit(cooler(), [["title", "turbo"]]))).toEqual({
      kind: "blocked",
      reason: "Save: another profile is titled Turbo",
    });
  });
});

describe("reading a POST's response", () => {
  const houseV1 = record("house-v1", {
    createdAt: "2026-09-02T08:10:00.000Z",
    profile: profile({ notes: "First pass." }),
    visibility: "hidden",
  });
  const houseV2 = record("house-v2", {
    metadata: { [REVISION_MARKER_KEY]: true },
    parentId: "house-v1",
    profile: profile(),
  });
  const turbo = record("turbo", { profile: profile({ title: "Turbo" }) });
  const removed = record("old", {
    profile: profile({ title: "Old house" }),
    visibility: "deleted",
  });
  const bundled = record("londonium", {
    isDefault: true,
    profile: profile({ title: "Londonium" }),
  });
  const otherV1 = record("other-v1", {
    profile: profile({ title: "Other" }),
    visibility: "hidden",
  });
  const otherV2 = record("other-v2", {
    metadata: { [REVISION_MARKER_KEY]: true },
    parentId: "other-v1",
    profile: profile({ title: "Other" }),
  });
  const library = buildProfileLibrary(
    [houseV1, houseV2, turbo, removed, bundled, otherV1, otherV2],
    [],
  );
  const decision = getSaveDecision(library, cooler(draftOf(houseV2)));
  const request = decision.kind === "create-revision" ? decision.request : null;

  if (!request) {
    throw new Error("Expected a Revision");
  }

  const created = record("house-v3", {
    createdAt: "2026-12-06T09:00:00.000Z",
    metadata: request.metadata,
    parentId: "house-v2",
    profile: request.profile,
  });

  it("finds a new record when it carries what was sent", () => {
    expect(readCreateResponse(library, request, created)).toBeNull();
  });

  it("accepts an omitted parent for New and treats any past lineage as unrelated", () => {
    const fresh = { metadata: {}, parentId: null, profile: profile({ title: "New profile" }) };
    const written = record("new", { profile: fresh.profile });

    expect(readCreateResponse(library, fresh, written)).toBeNull();
    expect(readCreateResponse(library, fresh, houseV1)).toEqual({
      kind: "removed",
      record: houseV1,
    });
  });

  it.each([
    ["a visible profile", turbo, "visible"],
    ["a Bundled Profile", bundled, "visible"],
    ["an earlier version of this profile", houseV1, "earlier-version"],
    ["a deleted profile", removed, "removed"],
    ["a version of another profile", otherV1, "removed"],
  ] as const)("reads a dedup onto %s", (_, returned, kind) => {
    expect(readCreateResponse(library, request, returned)).toEqual({ kind, record: returned });
  });

  it.each([
    ["was already in the library", { ...created, id: "turbo" }],
    ["is Bundled", { ...created, isDefault: true }],
    ["isn't visible", { ...created, visibility: "hidden" as const }],
    ["has another title", { ...created, profile: { ...created.profile, title: "Turbo" } }],
    ["has another parent", { ...created, parentId: null }],
  ])("reads a record that %s as a dedup", (_, returned) => {
    expect(readCreateResponse(library, request, returned)).not.toBeNull();
  });

  it("names the match in each message", () => {
    expect(describeCollision({ kind: "visible", record: turbo })).toBe("Identical to Turbo");
    expect(describeCollision({ kind: "removed", record: removed })).toBe(
      "Identical to Old house (deleted)",
    );
    expect(describeCollision({ kind: "earlier-version", record: houseV1 })).toMatch(
      /^Same as the version from 2 Sep, \d\d:10$/,
    );
  });
});
