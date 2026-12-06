import { describe, expect, it } from "vitest";

import { restoreStoredDraftState, useProfileDraftStore } from "./profile-draft-store";

const profile = { steps: [], title: "Turbo" };
const draft = {
  base: profile,
  draft: { ...profile, notes: "Mid-edit." },
  kind: "edit",
  source: { recordId: "profile:turbo", title: "Turbo" },
};

describe("restoring the stored draft", () => {
  it("keeps a draft this build can read", () => {
    expect(restoreStoredDraftState({ current: draft })).toEqual({
      current: draft,
      isDroppedDraftNoticePending: false,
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
});

describe("a Save that lands after the draft was replaced", () => {
  it("leaves the other profile's draft alone", () => {
    const allonge = {
      base: { steps: [], title: "Allonge" },
      draft: { steps: [], title: "Allonge" },
      kind: "edit" as const,
      source: { recordId: "profile:allonge", title: "Allonge" },
    };

    useProfileDraftStore.setState({ current: allonge });
    useProfileDraftStore.getState().completeSave("profile:turbo", draft.draft, draft.draft);

    expect(useProfileDraftStore.getState().current).toBe(allonge);
  });
});
