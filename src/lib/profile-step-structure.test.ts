import { describe, expect, it } from "vitest";

import type { ProfileRecord, WorkflowProfile } from "@/rest/types";

import {
  discardDraftChanges,
  editStep,
  getSelectedStepIndex,
  hasUnsavedChanges,
  openEditDraft,
  rebaseAfterSave,
  selectStep,
  type ProfileDraft,
} from "./profile-draft";
import { listProfileFlags } from "./profile-flags";
import { buildProfileLibrary } from "./profile-library";
import { getSaveDecision } from "./profile-save";
import {
  addStepAfter,
  deleteStep,
  duplicateStep,
  getStepLayout,
  getStepToolbar,
  moveDivider,
  moveStep,
  restoreDeletedStep,
  type StepDeletion,
} from "./profile-step-structure";

/** Steps as the Bridge stores them. Rise has no `volume` key, and Decline an off-grid 92.3 °C. */
const fill = {
  exit: { condition: "over", type: "pressure", value: 3 },
  flow: 4,
  limiter: null,
  name: "Fill",
  pump: "flow",
  seconds: 12,
  sensor: "water",
  temperature: 92,
  transition: "smooth",
  volume: 0,
  weight: null,
};
const bloom = { ...fill, exit: null, flow: 0, name: "Bloom", seconds: 8, sensor: "coffee" };
const rise = {
  exit: null,
  limiter: { range: 0.6, value: 3.5 },
  name: "Rise",
  pressure: 8.5,
  pump: "pressure",
  seconds: 6,
  sensor: "coffee",
  temperature: 93,
  transition: "smooth",
  weight: 36,
};
const decline = {
  ...rise,
  limiter: null,
  name: "Decline",
  pressure: 5.5,
  temperature: 92.3,
  volume: 0,
};

function profile(overrides: Partial<WorkflowProfile> = {}): WorkflowProfile {
  return {
    steps: [fill, bloom, rise, decline],
    target_volume_count_start: 2,
    title: "Daily",
    ...overrides,
  };
}

function record(id: string, stored: WorkflowProfile = profile()): ProfileRecord {
  return { id, isDefault: false, metadata: {}, profile: stored, visibility: "visible" };
}

function draftOf(stored: WorkflowProfile = profile()) {
  return openEditDraft(null, record("daily", stored));
}

function names(current: ProfileDraft) {
  return current.draft.steps?.map((step) => step.name);
}

function boundaryOf(current: ProfileDraft) {
  return current.draft.target_volume_count_start;
}

function deleted(current: ProfileDraft, stepKey: string) {
  const result = deleteStep(current, stepKey);

  if (!result) {
    throw new Error(`${stepKey} couldn't be deleted`);
  }

  return result;
}

function twentySteps(count = 20) {
  return draftOf(profile({ steps: Array.from({ length: count }, () => rise) }));
}

describe("Add after", () => {
  it("copies the pump mode, target, temperature, and sensor into the Bridge's stored form", () => {
    const added = addStepAfter(draftOf(), "s1");

    expect(added.draft.steps?.[1]).toStrictEqual({
      exit: null,
      flow: 4,
      limiter: null,
      name: "",
      pump: "flow",
      seconds: 10,
      sensor: "water",
      temperature: 92,
      transition: "fast",
      volume: 0,
      weight: null,
    });
  });

  it("keeps an off-grid temperature exactly as stored, and writes no target for the other mode", () => {
    const added = addStepAfter(draftOf(), "s4");

    expect(added.draft.steps?.[4]).toStrictEqual({
      exit: null,
      limiter: null,
      name: "",
      pressure: 5.5,
      pump: "pressure",
      seconds: 10,
      sensor: "coffee",
      temperature: 92.3,
      transition: "fast",
      volume: 0,
      weight: null,
    });
  });

  it("selects the new Step, which remembers nothing", () => {
    const remembering = editStep(draftOf(), "s1", { kind: "pump", pump: "pressure" });
    const added = addStepAfter(remembering, "s1");

    expect(added.stepKeys).toEqual(["s1", "s5", "s2", "s3", "s4"]);
    expect(added.selectedStepKey).toBe("s5");
    expect(added.stepMemory.s5).toBeUndefined();
  });
});

describe("Duplicate", () => {
  it("adds an exact copy after the Step, name included, and selects it", () => {
    const duplicated = duplicateStep(draftOf(), "s3");

    expect(names(duplicated)).toEqual(["Fill", "Bloom", "Rise", "Rise", "Decline"]);
    expect(duplicated.draft.steps?.[3]).toStrictEqual(rise);
    expect(duplicated.selectedStepKey).toBe("s5");
  });

  it("copies what the Step remembers, and editing the copy leaves the original alone", () => {
    const switched = editStep(draftOf(), "s3", { kind: "pump", pump: "flow" });
    const duplicated = duplicateStep(switched, "s3");

    expect(duplicated.stepMemory.s5).toEqual(switched.stepMemory.s3);

    const copyBack = editStep(duplicated, "s5", { kind: "pump", pump: "pressure" });
    const edited = editStep(copyBack, "s5", { field: "temperature", kind: "value", value: 90 });

    expect(edited.draft.steps?.[3]).toStrictEqual({ ...rise, temperature: 90 });
    expect(edited.draft.steps?.[2]).toBe(switched.draft.steps?.[2]);
    expect(edited.stepMemory.s3).toEqual(switched.stepMemory.s3);
  });
});

describe("the Preinfusion boundary", () => {
  it.each([
    ["after a Preinfusion Step", "s1", 3],
    ["after the last Preinfusion Step", "s2", 3],
    ["after a Pour Step", "s3", 2],
  ])("takes a Step added %s into Preinfusion only when it lands before Pour", (_, key, after) => {
    expect(boundaryOf(addStepAfter(draftOf(), key))).toBe(after);
    expect(boundaryOf(duplicateStep(draftOf(), key))).toBe(after);
  });

  it("takes a Step added after the last Step of an all-Preinfusion profile into Preinfusion", () => {
    expect(boundaryOf(addStepAfter(draftOf(profile({ target_volume_count_start: 4 })), "s4"))).toBe(
      5,
    );
  });

  it("never clamps a boundary past the last Step, and keeps its warning", () => {
    const past = draftOf(profile({ steps: [fill, bloom, rise], target_volume_count_start: 4 }));
    const added = addStepAfter(past, "s3");

    expect(boundaryOf(added)).toBe(5);
    expect(added.draft.steps).toHaveLength(4);
    expect(listProfileFlags(added.draft)).toContainEqual({
      flag: { level: "warning", note: "Preinfusion ends past the last Step" },
      key: "boundary",
    });
    expect(boundaryOf(deleted(past, "s3").draft)).toBe(3);
  });

  it("shrinks Preinfusion when one of its Steps is deleted, and not for a Pour Step", () => {
    expect(boundaryOf(deleted(draftOf(), "s2").draft)).toBe(1);
    expect(boundaryOf(deleted(draftOf(), "s3").draft)).toBe(2);
  });

  it("keeps the count when a Step moves, so a Step that crosses the divider changes sides", () => {
    const moved = moveStep(draftOf(), "s2", 1);

    expect(names(moved)).toEqual(["Fill", "Rise", "Bloom", "Decline"]);
    expect(boundaryOf(moved)).toBe(2);
  });

  it("leaves a missing boundary missing when nothing joins or leaves Preinfusion", () => {
    const { target_volume_count_start: _missing, ...bare } = profile();
    const edited = deleted(addStepAfter(draftOf(bare), "s1"), "s3").draft;

    expect(edited.draft).not.toHaveProperty("target_volume_count_start");
  });

  it("comes back in the base's stored form when it returns to the base's value", () => {
    const { target_volume_count_start: _missing, ...bare } = profile();
    const later = moveDivider(draftOf(bare), 1);

    expect(boundaryOf(later)).toBe(1);

    const back = moveDivider(later, -1);

    expect(back.draft).not.toHaveProperty("target_volume_count_start");
    expect(hasUnsavedChanges(back)).toBe(false);
  });
});

describe("the divider", () => {
  it("sits before the first Pour Step, and moves one Step at a time", () => {
    const current = draftOf();

    expect(getStepLayout(current).divider).toEqual({
      canMoveDown: true,
      canMoveUp: true,
      position: 2,
    });
    expect(boundaryOf(moveDivider(current, -1))).toBe(1);
    expect(boundaryOf(moveDivider(current, 1))).toBe(3);
  });

  it("sits above Step 1 with no preinfusion, and can't move higher", () => {
    const none = draftOf(profile({ target_volume_count_start: 0 }));

    expect(getStepLayout(none).divider).toEqual({
      canMoveDown: true,
      canMoveUp: false,
      position: 0,
    });
    expect(moveDivider(none, -1)).toBe(none);
  });

  it("sits below the last Step when every Step is preinfusion, and can't move lower", () => {
    const all = draftOf(profile({ target_volume_count_start: 4 }));

    expect(getStepLayout(all).divider).toMatchObject({ canMoveDown: false, position: 4 });
    expect(moveDivider(all, 1)).toBe(all);
  });

  it("draws a boundary past the last Step below the last Step, and moves up from there", () => {
    const past = draftOf(profile({ steps: [fill, bloom, rise], target_volume_count_start: 4 }));

    expect(getStepLayout(past).divider).toEqual({
      canMoveDown: false,
      canMoveUp: true,
      position: 3,
    });
    expect(boundaryOf(moveDivider(past, -1))).toBe(2);
  });

  it("draws a boundary between two Steps after the Step it's partway through", () => {
    const partway = draftOf(profile({ target_volume_count_start: 1.5 }));

    expect(getStepLayout(partway).divider.position).toBe(2);
    expect(boundaryOf(moveDivider(partway, 1))).toBe(3);
  });
});

describe("moving Steps", () => {
  it("swaps a Step with its neighbour and keeps it selected", () => {
    const moved = moveStep(selectStep(draftOf(), "s3"), "s3", -1);

    expect(names(moved)).toEqual(["Fill", "Rise", "Bloom", "Decline"]);
    expect(getSelectedStepIndex(moved)).toBe(1);
  });

  it("stops at the ends of the list", () => {
    const current = draftOf();

    expect(moveStep(current, "s1", -1)).toBe(current);
    expect(moveStep(current, "s4", 1)).toBe(current);
  });

  it("counts moving a Step and moving it back as no change", () => {
    const back = moveStep(moveStep(draftOf(), "s1", 1), "s1", -1);

    expect(back.draft.steps).toEqual(profile().steps);
    expect(hasUnsavedChanges(back)).toBe(false);
  });

  it("lets edits follow a Step, and a value moved back restores that Step's stored form", () => {
    const moved = moveStep(draftOf(), "s3", 1);
    const edited = editStep(moved, "s3", { field: "volume", kind: "value", value: 50 });

    expect(edited.draft.steps?.[3]).toMatchObject({ name: "Rise", volume: 50 });

    const undone = editStep(edited, "s3", { field: "volume", kind: "value", value: 0 });

    expect(undone.draft.steps?.[3]).not.toHaveProperty("volume");
    expect(hasUnsavedChanges(moveStep(undone, "s3", -1))).toBe(false);
  });
});

describe("deleting Steps", () => {
  it("removes the Step and what it remembers, and selects the Step in its place", () => {
    const remembering = editStep(draftOf(), "s2", { kind: "pump", pump: "pressure" });
    const { deletion, draft } = deleted(remembering, "s2");

    expect(names(draft)).toEqual(["Fill", "Rise", "Decline"]);
    expect(draft.stepKeys).toEqual(["s1", "s3", "s4"]);
    expect(draft.selectedStepKey).toBe("s3");
    expect(draft.stepMemory.s2).toBeUndefined();
    expect(deletion).toMatchObject({ label: "Bloom", wasPreinfusion: true });
  });

  it("selects the Step before when the last one goes", () => {
    expect(deleted(draftOf(), "s4").draft.selectedStepKey).toBe("s3");
  });

  it("labels a Step with no name as the list shows it", () => {
    const unnamed = draftOf(profile({ steps: [fill, { ...bloom, name: "" }] }));

    expect(deleted(unnamed, "s2").deletion.label).toBe("Step 2");
  });

  it("won't delete the last Step left", () => {
    expect(deleteStep(draftOf(profile({ steps: [fill] })), "s1")).toBeNull();
  });

  it("never issues a deleted Step's key again", () => {
    const added = addStepAfter(draftOf(), "s1");
    const readded = addStepAfter(deleted(added, "s5").draft, "s1");

    expect(readded.stepKeys).toEqual(["s1", "s6", "s2", "s3", "s4"]);
  });

  it("are brought back with their keys when the draft's changes are discarded", () => {
    const discarded = discardDraftChanges(deleted(draftOf(), "s2").draft);

    expect(discarded.stepKeys).toEqual(["s1", "s2", "s3", "s4"]);
    expect(names(discarded)).toEqual(["Fill", "Bloom", "Rise", "Decline"]);
    expect(discarded.selectedStepKey).toBe("s3");
  });
});

describe("Undo", () => {
  function deleteBloom() {
    const remembering = editStep(draftOf(), "s2", { kind: "pump", pump: "pressure" });

    return { before: remembering, ...deleted(remembering, "s2") };
  }

  function undo(current: ProfileDraft, deletion: StepDeletion) {
    const restored = restoreDeletedStep(current, deletion);

    if (!restored) {
      throw new Error("Undo was refused");
    }

    return restored;
  }

  it("puts the Step back exactly, with its key, what it remembered, and Preinfusion", () => {
    const { before, deletion, draft } = deleteBloom();
    const restored = undo(draft, deletion);

    expect(restored.draft).toEqual(before.draft);
    expect(restored.stepKeys).toEqual(before.stepKeys);
    expect(restored.stepMemory).toEqual(before.stepMemory);
    expect(restored.selectedStepKey).toBe("s2");
  });

  it("keeps edits, selections, and divider moves made since the delete", () => {
    const { deletion, draft } = deleteBloom();
    const edited = moveDivider(
      selectStep(editStep(draft, "s3", { field: "seconds", kind: "value", value: 9 }), "s4"),
      1,
    );
    const restored = undo(edited, deletion);

    expect(names(restored)).toEqual(["Fill", "Bloom", "Rise", "Decline"]);
    expect(restored.draft.steps?.[2]).toMatchObject({ name: "Rise", seconds: 9 });
    expect(boundaryOf(restored)).toBe(3);
  });

  it("leaves Preinfusion alone when the Step was a Pour Step", () => {
    const { deletion, draft } = deleted(draftOf(), "s3");

    expect(boundaryOf(undo(draft, deletion))).toBe(2);
  });

  it("is refused once the Steps have changed since the delete", () => {
    const { deletion, draft } = deleteBloom();

    expect(restoreDeletedStep(addStepAfter(draft, "s1"), deletion)).toBeNull();
    expect(restoreDeletedStep(moveStep(draft, "s3", 1), deletion)).toBeNull();
  });

  it("is refused the second time", () => {
    const { deletion, draft } = deleteBloom();

    expect(restoreDeletedStep(undo(draft, deletion), deletion)).toBeNull();
  });

  it("works after a Save, which leaves the Step to save again", () => {
    const { deletion, draft } = deleteBloom();
    const saved = rebaseAfterSave(draft, draft, record("daily-v2", draft.draft));
    const restored = undo(saved, deletion);

    expect(names(restored)).toEqual(["Fill", "Bloom", "Rise", "Decline"]);
    expect(hasUnsavedChanges(restored)).toBe(true);
  });
});

describe("a Save with the Steps changed", () => {
  const reordered = selectStep(moveStep(draftOf(), "s3", -1), "s3");
  const written = record("daily-v2", reordered.draft);

  it("lines the new base up by the keys it was saved with", () => {
    const saved = rebaseAfterSave(reordered, reordered, written);
    const undone = editStep(
      editStep(saved, "s3", { field: "volume", kind: "value", value: 50 }),
      "s3",
      { field: "volume", kind: "value", value: 0 },
    );

    expect(hasUnsavedChanges(undone)).toBe(false);
    expect(getSelectedStepIndex(discardDraftChanges(saved))).toBe(1);
  });

  it("keeps a reorder made while the Save was in flight, and moving it back is no change", () => {
    const saved = rebaseAfterSave(moveStep(reordered, "s4", -1), reordered, written);

    expect(hasUnsavedChanges(saved)).toBe(true);
    expect(hasUnsavedChanges(moveStep(saved, "s4", 1))).toBe(false);
  });

  it("keeps a delete made while the Save was in flight, and Discard brings the Step back", () => {
    const saved = rebaseAfterSave(deleted(reordered, "s2").draft, reordered, written);

    expect(names(saved)).toEqual(["Fill", "Rise", "Decline"]);
    expect(hasUnsavedChanges(saved)).toBe(true);
    expect(discardDraftChanges(saved).stepKeys).toEqual(["s1", "s3", "s2", "s4"]);
  });

  it("keeps an add made while the Save was in flight as a Step the base doesn't have", () => {
    const saved = rebaseAfterSave(addStepAfter(reordered, "s1"), reordered, written);

    expect(saved.baseStepKeys).not.toContain("s5");
    expect(hasUnsavedChanges(deleted(saved, "s5").draft)).toBe(false);
  });
});

describe("the toolbar", () => {
  const enabled = {
    addAfter: false,
    delete: false,
    duplicate: false,
    moveDown: false,
    moveUp: false,
  };

  it("acts on the selected Step, with Move stopping at the ends without a reason", () => {
    expect(getStepToolbar(draftOf(), true)).toEqual({
      disabled: { ...enabled, moveUp: true },
      reasons: [],
    });
    expect(getStepToolbar(selectStep(draftOf(), "s4"), true).disabled.moveDown).toBe(true);
  });

  it.each([20, 21])("can't add or duplicate with %i Steps, and says why", (count) => {
    const full = twentySteps(count);

    expect(getStepToolbar(full, true)).toEqual({
      disabled: { ...enabled, addAfter: true, duplicate: true, moveUp: true },
      reasons: ["A profile holds at most 20 Steps"],
    });
    expect(addStepAfter(full, "s1")).toBe(full);
    expect(duplicateStep(full, "s1")).toBe(full);
  });

  it("adds the twentieth Step", () => {
    expect(addStepAfter(twentySteps(19), "s1").draft.steps).toHaveLength(20);
  });

  it("can't delete or move the only Step, and says why", () => {
    expect(getStepToolbar(draftOf(profile({ steps: [fill] })), true)).toEqual({
      disabled: { ...enabled, delete: true, moveDown: true, moveUp: true },
      reasons: ["A profile needs at least one Step"],
    });
  });

  it("waits for a Step to be chosen while Profile settings is shown", () => {
    expect(getStepToolbar(draftOf(), false)).toEqual({
      disabled: { addAfter: true, delete: true, duplicate: true, moveDown: true, moveUp: true },
      reasons: ["Choose a Step to change the list"],
    });
  });
});

describe("saving a change to the Steps", () => {
  const library = buildProfileLibrary([record("daily")], []);

  it.each([
    ["an added Step", (current: ProfileDraft) => addStepAfter(current, "s1")],
    ["a duplicated Step", (current: ProfileDraft) => duplicateStep(current, "s4")],
    ["a moved Step", (current: ProfileDraft) => moveStep(current, "s3", 1)],
    ["a deleted Step", (current: ProfileDraft) => deleted(current, "s4").draft],
    ["a moved divider", (current: ProfileDraft) => moveDivider(current, 1)],
  ])("makes a Profile Revision for %s", (_, change) => {
    expect(getSaveDecision(library, change(draftOf()))).toMatchObject({
      kind: "create-revision",
    });
  });
});
