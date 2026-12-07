import { beforeEach, describe, expect, it } from "vitest";

import { useProfileDraftStore } from "./profile-draft-store";

const storageKey = "espresso-cockpit-profile-draft";
const profile = {
  steps: [
    { name: "Fill", pressure: 3, pump: "pressure", temperature: 93 },
    { name: "Pour", pressure: 9, pump: "pressure", temperature: 93 },
  ],
  title: "House",
};

describe("useProfileDraftStore", () => {
  beforeEach(() => {
    localStorage.clear();
    useProfileDraftStore.setState({ current: null });
  });

  it("gives a draft stored before the Step editor one key per Step", async () => {
    localStorage.setItem(
      storageKey,
      JSON.stringify({
        state: {
          current: {
            base: profile,
            draft: { ...profile, notes: "Unsaved." },
            kind: "edit",
            source: { recordId: "house", title: "House" },
          },
        },
        version: 1,
      }),
    );

    await useProfileDraftStore.persist.rehydrate();

    expect(useProfileDraftStore.getState().current).toMatchObject({
      draft: { notes: "Unsaved." },
      selectedStepKey: "s1",
      stepKeys: ["s1", "s2"],
    });
  });

  it("stores the selected Step with the draft", () => {
    useProfileDraftStore.getState().editRecord({ id: "house", profile });
    useProfileDraftStore.getState().selectStep("s2");

    const stored = JSON.parse(localStorage.getItem(storageKey) ?? "{}") as {
      state?: { current?: { selectedStepKey?: string; stepKeys?: string[] } };
      version?: number;
    };

    expect(stored.version).toBe(2);
    expect(stored.state?.current).toMatchObject({ selectedStepKey: "s2", stepKeys: ["s1", "s2"] });
  });

  it("leaves a draft of another profile alone when an earlier Save finishes", () => {
    const store = useProfileDraftStore.getState();

    store.editRecord({ id: "house", profile });
    const savedFrom = useProfileDraftStore.getState().current?.draft ?? profile;

    store.editRecord({ id: "turbo", profile: { ...profile, title: "Turbo" } });
    const turboDraft = useProfileDraftStore.getState().current;

    store.completeSave("house", savedFrom, { id: "house-v2", profile: { ...profile, notes: "x" } });

    expect(useProfileDraftStore.getState().current).toBe(turboDraft);
  });
});
