import { describe, expect, it } from "vitest";

import type { ProfileRecord, WorkflowProfile } from "@/rest/types";

import { forkDraft, openNewDraft } from "./profile-creation";
import {
  describeTitleProblem,
  discardDraftChanges,
  editBeverageType,
  editProfileValue,
  editStep,
  editStepName,
  editTextField,
  findTitleProblem,
  getReplaceDraftQuestion,
  getSelectedStepIndex,
  getTextFieldLock,
  getWaitingDraft,
  hasUnsavedChanges,
  isLoadedDraft,
  openEditDraft,
  openLoadedDraft,
  rebaseAfterTrial,
  trialProfile,
  rebaseAfterSave,
  selectStep,
  type ProfileDraft,
  type ProfileTextField,
} from "./profile-draft";
import { getSaveDecision } from "./profile-save";
import { buildProfileLibrary, linkActiveProfile, REVISION_MARKER_KEY } from "./profile-library";
import { addStepAfter } from "./profile-step-structure";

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

describe("the draft of the loaded profile", () => {
  const library = buildProfileLibrary([house], []);
  const hot = profile({ steps: [{ ...steps[0], temperature: 94 }, steps[1]] });
  const link = linkActiveProfile(library, hot);

  it("uses the linked id, even when a title changes or a Fork shares its parent", () => {
    const current = openLoadedDraft(null, link, hot);
    expect(current.base).toEqual(hot);
    expect(getWaitingDraft(current)).toBeNull();
    expect(getSaveDecision(library, current).kind).toBe("create-revision");
    const renamed = editTextField(current, "title", "Morning");
    expect(isLoadedDraft(renamed, link, hot)).toBe(true);
    expect(openEditDraft(renamed, house, hot)).toBe(renamed);
    expect(isLoadedDraft(forkDraft(renamed, library), link, hot)).toBe(false);
    expect(isLoadedDraft(draftOf(record("other", { profile: hot })), link, hot)).toBe(false);
    expect(trialProfile(renamed, house)).toEqual(hot);
  });

  it("picks up fresh drift on a clean draft without losing dirty edits", () => {
    const clean = draftOf();
    expect(openLoadedDraft(clean, link, hot).draft).toEqual(hot);
    const dirty = editTextField(clean, "author", "Sam");
    expect(openLoadedDraft(dirty, link, hot)).toBe(dirty);
  });

  it("moves the discard point without losing a rename or edits made during a trial", () => {
    const current = openLoadedDraft(null, link, hot);
    const tried = editTextField(current, "title", "Morning");
    const later = editTextField(tried, "notes", "Sweeter");
    const next = rebaseAfterTrial(later, tried, trialProfile(tried, house));
    expect(next.draft).toMatchObject({ title: "Morning", notes: "Sweeter", target_weight: 36 });
    expect(discardDraftChanges(next).draft).toEqual(hot);
    expect(rebaseAfterTrial(draftOf(record("other")), tried, hot).draft.title).toBe("other");
  });

  it("links a New or Fork only after trying it, and still saves against its original source", () => {
    for (const current of [
      openNewDraft(library),
      forkDraft(openLoadedDraft(null, link, hot), library),
    ]) {
      const trial = trialProfile(current, undefined);
      const unmatched = linkActiveProfile(library, trial);
      expect(isLoadedDraft(current, unmatched, trial)).toBe(false);
      const written = rebaseAfterTrial(current, current, trial);
      expect(isLoadedDraft(written, unmatched, trial)).toBe(true);
      expect(getSaveDecision(library, written).kind).toBe(
        current.kind === "new" ? "create-profile" : "create-fork",
      );
    }
  });
});

describe("opening a draft", () => {
  it("seeds both the base and the draft from the complete stored profile", () => {
    const opened = draftOf();

    expect(opened).toEqual({
      base: house.profile,
      baseStepKeys: ["s1", "s2"],
      draft: house.profile,
      kind: "edit",
      selectedStepKey: "s1",
      source: { recordId: "house", title: "House" },
      stepKeys: ["s1", "s2"],
      stepKeysMinted: 2,
      stepMemory: {},
    });
    expect(opened.draft).toHaveProperty("legacy_field");
  });

  it("resumes the waiting draft when it's of the same record", () => {
    const waiting = edit(draftOf(), [["notes", "Changed."]]);

    expect(openEditDraft(waiting, house)).toBe(waiting);
  });

  it("starts over when the waiting draft is of another record", () => {
    const waiting = edit(draftOf(record("turbo")), [["notes", "Changed."]]);

    expect(openEditDraft(waiting, house).source?.recordId).toBe("house");
  });
});

describe("creating profiles", () => {
  const library = buildProfileLibrary([house], []);

  it("starts New with one pressure Step and restores it on Discard", () => {
    const opened = openNewDraft(library);

    expect(opened).toMatchObject({
      kind: "new",
      source: null,
      selectedStepKey: "s1",
      stepKeys: ["s1"],
    });
    expect(opened.draft).toEqual({
      title: "New profile",
      author: "",
      beverage_type: "espresso",
      tank_temperature: 0,
      target_volume: 0,
      target_volume_count_start: 0,
      target_weight: 0,
      version: "2",
      steps: [
        {
          name: "Step 1",
          pump: "pressure",
          pressure: 9,
          sensor: "coffee",
          temperature: 93,
          transition: "fast",
          seconds: 30,
          volume: 0,
          weight: null,
          exit: null,
          limiter: null,
        },
      ],
    });
    expect(getWaitingDraft(opened)).toBeNull();
    expect(discardDraftChanges(addStepAfter(opened, "s1")).draft).toEqual(opened.draft);
  });

  it("chooses the first free title, ignoring case, spaces, and removed records", () => {
    const taken = buildProfileLibrary(
      [
        house,
        record(" NEW profile "),
        record("New profile 2", { visibility: "deleted" }),
        record("house COPY"),
        record(" House copy 2 "),
        record("House copy 4"),
      ],
      [],
    );

    expect(openNewDraft(taken).draft.title).toBe("New profile 2");
    expect(forkDraft(draftOf(), taken).draft.title).toBe("House copy 3");
  });

  it("duplicates a Bundled profile with editable text and a clean retitled base", () => {
    const bundled = record("bundled", { isDefault: true, profile: profile() });
    const bundledLibrary = buildProfileLibrary([bundled], []);
    const copy = forkDraft(draftOf(bundled), bundledLibrary);

    expect(copy).toMatchObject({
      kind: "fork",
      source: { recordId: "bundled", title: "House" },
      draft: { ...bundled.profile, title: "House copy" },
    });
    expect(getTextFieldLock(bundledLibrary, copy)).toBeNull();
    expect(getWaitingDraft(copy)).toBeNull();
    expect(bundled.profile.title).toBe("House");
  });

  it("keeps edits and Step selection on Save as new, then discards back to the retitled source", () => {
    const edited = edit(addStepAfter(draftOf(), "s1"), [
      ["notes", "Keep me"],
      ["title", "Tentative"],
    ]);
    const copy = forkDraft(edited, library);

    expect(copy.draft).toEqual({ ...edited.draft, title: "House copy" });
    expect(copy.selectedStepKey).toBe("s3");
    expect(copy.stepKeys).toEqual(["s1", "s3", "s2"]);
    expect(hasUnsavedChanges(copy)).toBe(true);
    const discarded = discardDraftChanges(copy);

    expect(discarded.draft).toEqual({ ...house.profile, title: "House copy" });
    expect(discarded.stepKeys).toEqual(["s1", "s2"]);
    expect(getWaitingDraft(discarded)).toBeNull();
  });

  it("guards a changed copy even when opening its parent, and a changed edit when making a copy", () => {
    const edited = edit(draftOf(), [["notes", "Keep"]]);
    const copy = forkDraft(edited, library);

    expect(getReplaceDraftQuestion(copy, openEditDraft(copy, house))).toBe(
      "House copy has unsaved changes. Opening House discards them.",
    );
    expect(getReplaceDraftQuestion(edited, forkDraft(draftOf(), library))).toBe(
      "House has unsaved changes. Opening House copy discards them.",
    );
    expect(getReplaceDraftQuestion(edited, openNewDraft(library))).toBe(
      "House has unsaved changes. Opening New profile discards them.",
    );
  });

  it("rejects a parent's title and a default title taken since opening New or Duplicate", () => {
    const copy = forkDraft(draftOf(), library);
    const fresh = openNewDraft(library);
    const otherCopy = record("house copy");
    const otherNew = record(" NEW PROFILE ");
    const changed = buildProfileLibrary([house, otherCopy, otherNew], []);

    expect(findTitleProblem(changed, copy, " HOUSE ")).toEqual({ by: house, kind: "taken" });
    expect(findTitleProblem(changed, copy, copy.draft.title)).toEqual({
      by: otherCopy,
      kind: "taken",
    });
    expect(findTitleProblem(changed, fresh, fresh.draft.title)).toEqual({
      by: otherNew,
      kind: "taken",
    });
  });
});

describe("unsaved changes", () => {
  it("are none on a fresh draft", () => {
    expect(hasUnsavedChanges(draftOf())).toBe(false);
  });

  it.each([
    ["title", "House espresso"],
    ["author", "Sam"],
    ["notes", "Grind finer."],
  ] as const)("count a changed %s", (field, value) => {
    expect(hasUnsavedChanges(edit(draftOf(), [[field, value]]))).toBe(true);
  });

  it("don't count an edit that was undone", () => {
    const undone = edit(draftOf(), [
      ["notes", "Grind finer."],
      ["notes", "House notes."],
    ]);

    expect(hasUnsavedChanges(undone)).toBe(false);
    expect(undone.draft).toEqual(house.profile);
  });

  it("don't count typing a missing field and clearing it again", () => {
    const bare = record("bare", { profile: profile({ author: undefined, notes: null }) });
    const undone = edit(draftOf(bare), [
      ["author", "Sam"],
      ["author", ""],
      ["notes", "x"],
      ["notes", ""],
    ]);

    expect(hasUnsavedChanges(undone)).toBe(false);
    expect(undone.draft.notes).toBeNull();
    expect(undone.draft.author).toBeUndefined();
  });

  it("don't count a title retyped with spaces around it", () => {
    expect(hasUnsavedChanges(edit(draftOf(), [["title", "  House  "]]))).toBe(false);
  });

  it("keep the base's own spacing when the title is typed back", () => {
    const spaced = record("spaced", { profile: profile({ title: " House " }) });
    const undone = edit(draftOf(spaced), [
      ["title", "Other"],
      ["title", "House"],
    ]);

    expect(undone.draft.title).toBe(" House ");
    expect(hasUnsavedChanges(undone)).toBe(false);
  });

  it("count a title that differs only in letter case", () => {
    expect(hasUnsavedChanges(edit(draftOf(), [["title", "HOUSE"]]))).toBe(true);
  });

  it("ignore key order and explicit nulls", () => {
    const reordered: ProfileDraft = {
      ...draftOf(),
      draft: {
        steps: steps.map(({ exit: _exit, ...step }) => step),
        version: "2",
        title: "House",
        target_weight: 36,
        notes: "House notes.",
        legacy_field: "kept as the Bridge returned it",
        beverage_type: "espresso",
        author: "Decent",
      },
    };

    expect(hasUnsavedChanges(reordered)).toBe(false);
  });

  it("count a change to a Step", () => {
    const changed: ProfileDraft = {
      ...draftOf(),
      draft: profile({ steps: [steps[0]!, { ...steps[1]!, pressure: 9 }] }),
    };

    expect(hasUnsavedChanges(changed)).toBe(true);
  });
});

describe("a waiting draft", () => {
  const turbo = record("turbo", { profile: profile({ title: "Turbo" }) });
  const waiting = edit(draftOf(), [
    ["title", "House espresso"],
    ["notes", "Grind finer."],
  ]);

  it("is one with unsaved changes", () => {
    expect(getWaitingDraft(waiting)).toBe(waiting);
  });

  it("isn't a clean draft, or no draft at all", () => {
    const undone = edit(draftOf(), [
      ["notes", "Grind finer."],
      ["notes", "House notes."],
    ]);

    expect(getWaitingDraft(draftOf())).toBeNull();
    expect(getWaitingDraft(undone)).toBeNull();
    expect(getWaitingDraft(null)).toBeNull();
  });

  it("keeps the selected Step when its changes are discarded", () => {
    expect(discardDraftChanges(selectStep(waiting, "s2")).selectedStepKey).toBe("s2");
  });

  it("goes back to its base when its changes are discarded, keeping its source", () => {
    const discarded = discardDraftChanges(waiting);

    expect(discarded.draft).toBe(house.profile);
    expect(discarded.source).toEqual({ recordId: "house", title: "House" });
    expect(getWaitingDraft(discarded)).toBeNull();
  });

  it("asks before another profile replaces it, naming both by their current titles", () => {
    expect(getReplaceDraftQuestion(waiting, draftOf(turbo))).toBe(
      "House espresso has unsaved changes. Opening Turbo discards them.",
    );
  });

  it("is resumed without asking by opening the same profile", () => {
    expect(getReplaceDraftQuestion(waiting, openEditDraft(waiting, house))).toBeNull();
  });

  it("isn't guarded once clean, or when there's no draft", () => {
    expect(getReplaceDraftQuestion(draftOf(), draftOf(turbo))).toBeNull();
    expect(getReplaceDraftQuestion(discardDraftChanges(waiting), draftOf(turbo))).toBeNull();
    expect(getReplaceDraftQuestion(null, draftOf(turbo))).toBeNull();
  });
});

describe("finishing a Save", () => {
  const written = record("house-v2", { profile: profile({ notes: "Saved." }) });

  it("moves the base, the draft, and the source to what was written", () => {
    const saving = edit(draftOf(), [["notes", "Saved."]]);
    const saved = rebaseAfterSave(saving, saving, written);

    expect(saved).toMatchObject({
      base: written.profile,
      draft: written.profile,
      source: { recordId: "house-v2", title: "House" },
    });
    expect(hasUnsavedChanges(saved)).toBe(false);
  });

  it("keeps edits made while the Save was in flight unsaved on top of the new base", () => {
    const saving = edit(draftOf(), [["notes", "Saved."]]);
    const saved = rebaseAfterSave(edit(saving, [["author", "Sam"]]), saving, written);

    expect(saved.base).toBe(written.profile);
    expect(saved.draft.author).toBe("Sam");
    expect(hasUnsavedChanges(saved)).toBe(true);
  });

  it.each([
    ["New", () => openNewDraft(buildProfileLibrary([], []))],
    ["Copy", () => forkDraft(draftOf(), buildProfileLibrary([house], []))],
  ] as const)("turns %s into an Edit after Save and leaves a replacement alone", (_, create) => {
    const saving = editStepName(create(), "s1", "Bloom");
    const replacement = create();
    const saved = rebaseAfterSave(saving, saving, written);

    expect(saved).toMatchObject({
      kind: "edit",
      source: { recordId: written.id, title: "House" },
      draft: written.profile,
    });
    expect(getWaitingDraft(saved)).toBeNull();
    expect(rebaseAfterSave(replacement, saving, written)).toBe(replacement);
  });

  it("leaves a draft of another profile alone", () => {
    const other = draftOf(record("turbo"));

    expect(rebaseAfterSave(other, draftOf(), written)).toBe(other);
  });
});

describe("title rules", () => {
  const turbo = record("turbo", { profile: profile({ title: "Turbo" }) });
  const removed = record("removed", {
    profile: profile({ title: "Old house" }),
    visibility: "deleted",
  });
  const superseded = record("house-v1", {
    profile: profile({ title: "First house" }),
    visibility: "hidden",
  });
  const houseRevision = record("house-v2", {
    metadata: { [REVISION_MARKER_KEY]: true },
    parentId: "house-v1",
    profile: profile({ title: "House v2" }),
  });
  const library = buildProfileLibrary([house, turbo, removed, superseded, houseRevision], []);

  it.each([
    ["an empty title", ""],
    ["a title of spaces", "   "],
  ])("reject %s", (_, title) => {
    expect(findTitleProblem(library, draftOf(), title)).toEqual({ kind: "empty" });
  });

  it.each([
    ["the same title", "House"],
    ["the same title in another case, with spaces", "  hOUSE "],
    ["a free title", "House espresso"],
    ["a removed profile's title", "Old house"],
    ["a Superseded profile's title", "first HOUSE"],
  ])("allow %s", (_, title) => {
    expect(findTitleProblem(library, draftOf(), title)).toBeNull();
  });

  it("reject renaming onto another visible profile's title, ignoring case and spaces", () => {
    expect(findTitleProblem(library, draftOf(), " turbo")).toEqual({ by: turbo, kind: "taken" });
  });

  it("check only for an empty title before the library has been read", () => {
    expect(findTitleProblem(null, draftOf(), "Turbo")).toBeNull();
    expect(findTitleProblem(null, draftOf(), " ")).toEqual({ kind: "empty" });
  });

  it("allow keeping a title another visible profile already shares", () => {
    const twin = record("twin", { profile: profile({ title: "house" }) });
    const sharing = buildProfileLibrary([house, twin], []);

    expect(findTitleProblem(sharing, draftOf(), "House")).toBeNull();
    expect(findTitleProblem(sharing, draftOf(twin), "HOUSE ")).toBeNull();
  });

  it("describe each problem for the message strip", () => {
    expect(describeTitleProblem({ kind: "empty" })).toBe("a profile needs a title");
    expect(describeTitleProblem({ by: turbo, kind: "taken" })).toBe(
      "another profile is titled Turbo",
    );
  });
});

describe("Bundled lock", () => {
  const bundled = record("bundled", { isDefault: true, profile: profile({ title: "Londonium" }) });
  const library = buildProfileLibrary([house, bundled], []);

  it("locks the text fields of a Bundled Profile with the reason", () => {
    expect(getTextFieldLock(library, draftOf(bundled))).toBe(
      "A Bundled Profile's title, author, and notes unlock once something it runs has changed",
    );
  });

  it("unlocks them once something it runs has changed", () => {
    const changed: ProfileDraft = {
      ...draftOf(bundled),
      draft: { ...bundled.profile, tank_temperature: 40 },
    };

    expect(getTextFieldLock(library, changed)).toBeNull();
  });

  it("leaves the operator's profiles unlocked", () => {
    expect(getTextFieldLock(library, draftOf())).toBeNull();
  });

  it("locks every profile's text fields until the library has been read", () => {
    expect(getTextFieldLock(null, draftOf())).toBe(
      "Title, author, and notes unlock once the Profile Library has been read",
    );
  });
});

describe("editing Steps", () => {
  it("keys every Step and selects the first", () => {
    const opened = draftOf();

    expect(opened.stepKeys).toEqual(["s1", "s2"]);
    expect(getSelectedStepIndex(opened)).toBe(0);
  });

  it("selects a Step by its key, and ignores a key that isn't there", () => {
    const selected = selectStep(draftOf(), "s2");

    expect(selected.selectedStepKey).toBe("s2");
    expect(getSelectedStepIndex(selected)).toBe(1);
    expect(selectStep(selected, "s9")).toBe(selected);
  });

  it("falls back to the first Step when the selected key is gone", () => {
    expect(getSelectedStepIndex({ ...draftOf(), selectedStepKey: "s9" })).toBe(0);
  });

  it("writes one value and leaves every other value exactly as stored", () => {
    const edited = editStep(draftOf(), "s2", { field: "temperature", kind: "value", value: 92.5 });

    expect(edited.draft.steps).toEqual([steps[0], { ...steps[1], temperature: 92.5 }]);
    expect(edited.draft.steps?.[0]).toBe(steps[0]);
    expect(edited.base).toBe(house.profile);
    expect(hasUnsavedChanges(edited)).toBe(true);
  });

  it("writes the target into the Step's pump mode", () => {
    const flowStep = { flow: 4, name: "Fill", pump: "flow", seconds: 8, temperature: 93 };
    const flowing = draftOf(record("flowing", { profile: profile({ steps: [flowStep] }) }));

    expect(
      editStep(flowing, "s1", { field: "target", kind: "value", value: 4.5 }).draft.steps,
    ).toEqual([{ ...flowStep, flow: 4.5 }]);
  });

  it("counts a value moved back to where it was as no change", () => {
    const movedBack = editStep(
      editStep(draftOf(), "s2", { field: "target", kind: "value", value: 9 }),
      "s2",
      { field: "target", kind: "value", value: 8.5 },
    );

    expect(hasUnsavedChanges(movedBack)).toBe(false);
  });

  it("trims a Step name, and keeps a blank one blank", () => {
    expect(editStepName(draftOf(), "s1", "  Bloom ").draft.steps?.[0]?.name).toBe("Bloom");
    expect(editStepName(draftOf(), "s1", "   ").draft.steps?.[0]?.name).toBe("");
  });

  it("restores the base's exact stored name when it's typed back", () => {
    const spaced = record("spaced", {
      profile: profile({ steps: [{ ...steps[0], name: " Fill " }, steps[1]!] }),
    });
    const undone = editStepName(editStepName(draftOf(spaced), "s1", "Pre"), "s1", "Fill");

    expect(undone.draft.steps?.[0]?.name).toBe(" Fill ");
    expect(hasUnsavedChanges(undone)).toBe(false);
  });

  it("writes nothing into a name that was missing and stays blank", () => {
    const { name: _name, ...unnamed } = steps[1]!;
    const blank = record("blank", { profile: profile({ steps: [steps[0]!, unnamed] }) });
    const undone = editStepName(editStepName(draftOf(blank), "s2", "Pour"), "s2", " ");

    expect(undone.draft.steps?.[1]).not.toHaveProperty("name", "");
    expect(hasUnsavedChanges(undone)).toBe(false);
  });
});

describe("remembered values", () => {
  it("are kept per Step with the draft, and forgotten when its changes are discarded", () => {
    const switched = editStep(draftOf(), "s2", { kind: "pump", pump: "flow" });

    expect(switched.stepMemory.s2?.goals?.pressure).toEqual({ flow: 2.2, pressure: 8.5 });
    expect(switched.stepMemory.s1).toBeUndefined();
    expect(discardDraftChanges(switched).stepMemory).toEqual({});
  });

  it("bring a Step back exactly, so switching pump mode and back leaves no change", () => {
    const back = editStep(editStep(draftOf(), "s2", { kind: "pump", pump: "flow" }), "s2", {
      kind: "pump",
      pump: "pressure",
    });

    expect(back.draft.steps?.[1]).toEqual(steps[1]);
    expect(hasUnsavedChanges(back)).toBe(false);
  });
});

describe("profile settings", () => {
  it("set Tank preheat and Stop at volume, restoring the stored form when moved back", () => {
    const bare = draftOf();
    const preheated = editProfileValue(bare, "tank_temperature", 30);

    expect(preheated.draft.tank_temperature).toBe(30);
    expect(editProfileValue(preheated, "tank_temperature", 0).draft).not.toHaveProperty(
      "tank_temperature",
    );
    expect(hasUnsavedChanges(editProfileValue(preheated, "tank_temperature", 0))).toBe(false);
    expect(editProfileValue(bare, "target_volume", 200).draft.target_volume).toBe(200);
  });

  it("set the beverage type, restoring the stored form when chosen back", () => {
    const cleaning = editBeverageType(draftOf(), "cleaning");

    expect(cleaning.draft.beverage_type).toBe("cleaning");
    expect(editBeverageType(cleaning, "espresso").draft.beverage_type).toBe("espresso");
    expect(hasUnsavedChanges(editBeverageType(cleaning, "espresso"))).toBe(false);
  });

  it("leave target_weight and version exactly as stored", () => {
    const edited = editBeverageType(editProfileValue(draftOf(), "target_volume", 200), "manual");

    expect(edited.draft).toMatchObject({
      legacy_field: house.profile.legacy_field,
      target_weight: 36,
      version: "2",
    });
  });
});
