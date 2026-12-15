import { beforeEach, describe, expect, it } from "vitest";

import { forkDraft, openNewDraft } from "@/lib/profile-creation";
import { openEditDraft } from "@/lib/profile-draft";
import { buildProfileLibrary } from "@/lib/profile-library";

import {
  restoreStoredDraftState,
  selectWaitingRecordId,
  useProfileDraftStore,
} from "./profile-draft-store";

const storageKey = "espresso-cockpit-profile-draft";
const profile = {
  steps: [
    { name: "Fill", pressure: 3, pump: "pressure", temperature: 93 },
    { name: "Pour", pressure: 9, pump: "pressure", temperature: 93 },
  ],
  title: "House",
};
const house = { id: "house", profile };
const library = buildProfileLibrary([house], []);
const draft = {
  base: profile,
  baseStepKeys: ["s1", "s2"],
  draft: { ...profile, notes: "Mid-edit." },
  kind: "edit",
  selectedStepKey: "s1",
  source: { recordId: "house", title: "House" },
  stepKeys: ["s1", "s2"],
  stepKeysMinted: 2,
  stepMemory: { s2: { caps: { pressure: { range: 0.6, value: 4 } } } },
};

function storeAs(version: number, current: unknown) {
  localStorage.setItem(storageKey, JSON.stringify({ state: { current }, version }));
}

beforeEach(() => {
  localStorage.clear();
  useProfileDraftStore.setState({ current: null, isDroppedDraftNoticePending: false });
});

describe("restoring the stored draft", () => {
  it("keeps a draft this build can read", () => {
    expect(restoreStoredDraftState({ current: draft })).toEqual({
      current: draft,
      isDroppedDraftNoticePending: false,
    });
  });

  it("starts a draft stored before Steps remembered anything with nothing remembered", () => {
    const { stepMemory: _memory, ...beforeMemory } = draft;

    expect(restoreStoredDraftState({ current: beforeMemory }).current?.stepMemory).toEqual({});
  });

  it("lines up the base Steps of a draft stored before Steps could be reordered by index", () => {
    const { baseStepKeys: _base, stepKeysMinted: _minted, ...beforeReorder } = draft;
    const reordered = {
      ...beforeReorder,
      draft: { ...profile, steps: [...profile.steps, profile.steps[1]] },
      selectedStepKey: "s3",
      stepKeys: ["s1", "s2", "s3"],
    };

    expect(restoreStoredDraftState({ current: reordered }).current).toMatchObject({
      baseStepKeys: ["s1", "s2"],
      stepKeysMinted: 3,
    });
  });

  it.each([
    ["a New draft with a source", { kind: "new" }],
    ["a copy without a source", { kind: "fork", source: null }],
    ["the same key twice", { stepKeys: ["s1", "s1"] }],
    ["a key for every Step but one", { stepKeys: ["s1"] }],
    ["base keys that don't match the base Steps", { baseStepKeys: ["s1", "s2", "s3"] }],
    ["the same base key twice", { baseStepKeys: ["s2", "s2"] }],
    ["a key past the ones it has issued", { stepKeys: ["s1", "s4"] }],
  ])("drops a draft holding %s, and owes a notice", (_, broken) => {
    expect(restoreStoredDraftState({ current: { ...draft, ...broken } })).toEqual({
      current: null,
      isDroppedDraftNoticePending: true,
    });
  });

  it("drops a draft this build can't read, and owes a notice", () => {
    expect(restoreStoredDraftState({ current: { ...draft, kind: "sketch" } })).toEqual({
      current: null,
      isDroppedDraftNoticePending: true,
    });
  });

  it("owes no notice when nothing was stored", () => {
    for (const persisted of [undefined, {}, { current: null }]) {
      expect(restoreStoredDraftState(persisted)).toEqual({
        current: null,
        isDroppedDraftNoticePending: false,
      });
    }
  });

  it("keeps owing a notice that hasn't been dismissed", () => {
    expect(restoreStoredDraftState({ current: null, isDroppedDraftNoticePending: true })).toEqual({
      current: null,
      isDroppedDraftNoticePending: true,
    });
  });

  it("gives a draft stored before the Step editor one key per Step", async () => {
    const { selectedStepKey: _selected, stepKeys: _keys, ...beforeSteps } = draft;
    storeAs(1, beforeSteps);

    await useProfileDraftStore.persist.rehydrate();

    expect(useProfileDraftStore.getState()).toMatchObject({
      current: { draft: { notes: "Mid-edit." }, selectedStepKey: "s1", stepKeys: ["s1", "s2"] },
      isDroppedDraftNoticePending: false,
    });
  });

  it("drops a draft stored under a version it doesn't know, and owes a notice", async () => {
    for (const version of [0, 3]) {
      storeAs(version, draft);

      await useProfileDraftStore.persist.rehydrate();

      expect(useProfileDraftStore.getState()).toMatchObject({
        current: null,
        isDroppedDraftNoticePending: true,
      });
    }
  });
});

describe("useProfileDraftStore", () => {
  it.each([openNewDraft(library), forkDraft(openEditDraft(null, house), library)])(
    "restores a changed $kind draft without marking any library record for Resume",
    async (opened) => {
      const store = useProfileDraftStore.getState();

      store.openDraft(opened);
      store.setTextField("notes", "Keep this");
      await useProfileDraftStore.persist.rehydrate();

      const restored = useProfileDraftStore.getState();

      expect(restored.current).toEqual({
        ...opened,
        draft: { ...opened.draft, notes: "Keep this" },
      });
      expect(selectWaitingRecordId(restored)).toBeNull();
    },
  );

  it("marks an edited record for Resume only while it has unsaved changes", () => {
    const store = useProfileDraftStore.getState();

    store.openDraft(openEditDraft(null, house));
    expect(selectWaitingRecordId(useProfileDraftStore.getState())).toBeNull();
    store.setTextField("notes", "Keep this");
    expect(selectWaitingRecordId(useProfileDraftStore.getState())).toBe("house");
  });

  it("stores the selected Step with the draft", () => {
    useProfileDraftStore.getState().openDraft(openEditDraft(null, house));
    useProfileDraftStore.getState().selectStep("s2");

    const stored = JSON.parse(localStorage.getItem(storageKey) ?? "{}") as {
      state?: { current?: { selectedStepKey?: string; stepKeys?: string[] } };
      version?: number;
    };

    expect(stored.version).toBe(2);
    expect(stored.state?.current).toMatchObject({ selectedStepKey: "s2", stepKeys: ["s1", "s2"] });
  });

  it("stores what each Step remembers with the draft", () => {
    const store = useProfileDraftStore.getState();

    store.openDraft(openEditDraft(null, house));
    store.editStep("s1", { kind: "pump", pump: "flow" });

    const stored = JSON.parse(localStorage.getItem(storageKey) ?? "{}") as {
      state?: { current?: unknown };
    };

    expect(stored.state?.current).toMatchObject({
      stepMemory: { s1: { goals: { pressure: { pressure: 3, pump: "pressure" } } } },
    });
    expect(restoreStoredDraftState(stored.state).current?.stepMemory).toEqual(
      useProfileDraftStore.getState().current?.stepMemory,
    );
  });

  it("leaves a draft of another profile alone when an earlier Save finishes", () => {
    const store = useProfileDraftStore.getState();

    store.openDraft(openEditDraft(null, house));
    const savedFrom = useProfileDraftStore.getState().current!;

    store.openDraft(openEditDraft(null, { id: "turbo", profile: { ...profile, title: "Turbo" } }));
    const turboDraft = useProfileDraftStore.getState().current;

    store.completeSave(savedFrom, { id: "house-v2", profile: { ...profile, notes: "x" } });

    expect(useProfileDraftStore.getState().current).toBe(turboDraft);
  });
});
