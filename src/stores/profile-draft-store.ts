import { z } from "zod";
import { create } from "zustand";
import { persist } from "zustand/middleware";

import {
  discardDraftChanges,
  editTextField,
  getWaitingDraft,
  openEditDraft,
  type ProfileDraft,
  type ProfileTextField,
} from "@/lib/profile-draft";
import { getProfileTitle } from "@/lib/workflow-utils";
import { workflowProfileSchema, type ProfileRecord, type WorkflowProfile } from "@/rest/types";

const storedProfileDraftSchema = z.object({
  base: workflowProfileSchema,
  draft: workflowProfileSchema,
  kind: z.literal("edit"),
  source: z.object({ recordId: z.string(), title: z.string() }),
});

type StoredProfileDraftState = Pick<ProfileDraftState, "current" | "isDroppedDraftNoticePending">;

interface ProfileDraftState {
  current: ProfileDraft | null;
  /** A stored draft this build couldn't read was dropped, and the operator hasn't been told yet. */
  isDroppedDraftNoticePending: boolean;
  completeSave: (recordId: string, savedFrom: WorkflowProfile, written: WorkflowProfile) => void;
  discardChanges: () => void;
  dismissDroppedDraftNotice: () => void;
  editRecord: (record: ProfileRecord) => void;
  setTextField: (field: ProfileTextField, value: string) => void;
}

/**
 * Reads what was stored under this build's version. A draft that doesn't parse is dropped rather
 * than half-restored, and the operator is owed a notice about it until they dismiss it.
 */
export function restoreStoredDraftState(persisted: unknown): StoredProfileDraftState {
  const stored = persisted as Partial<Record<keyof StoredProfileDraftState, unknown>> | undefined;
  const parsed = storedProfileDraftSchema.safeParse(stored?.current);

  return {
    current: parsed.data ?? null,
    isDroppedDraftNoticePending:
      stored?.isDroppedDraftNoticePending === true || (stored?.current != null && !parsed.success),
  };
}

/**
 * The one Profile Draft, kept on the tablet so leaving the editor, sleep, a reload, or a redeploy
 * can't lose it. It's never written to the Bridge.
 */
export const useProfileDraftStore = create<ProfileDraftState>()(
  persist(
    (set) => ({
      current: null,
      isDroppedDraftNoticePending: false,
      // The base moves to what the Bridge wrote. The draft does too, unless it was edited while the
      // save was in flight, in which case those edits stay unsaved on top of the new base. A draft
      // of another profile, opened while the save was in flight, is left alone.
      completeSave: (recordId, savedFrom, written) =>
        set(({ current }) => ({
          current:
            current?.source.recordId === recordId
              ? {
                  ...current,
                  base: written,
                  draft: current.draft === savedFrom ? written : current.draft,
                  source: { ...current.source, title: getProfileTitle(written) },
                }
              : current,
        })),
      discardChanges: () =>
        set(({ current }) => ({ current: current && discardDraftChanges(current) })),
      dismissDroppedDraftNotice: () => set({ isDroppedDraftNoticePending: false }),
      editRecord: (record) => set(({ current }) => ({ current: openEditDraft(current, record) })),
      setTextField: (field, value) =>
        set(({ current }) => ({ current: current && editTextField(current, field, value) })),
    }),
    {
      merge: (persisted, current) => ({ ...current, ...restoreStoredDraftState(persisted) }),
      // Version 1 is the first, so a draft stored under any other version can't be read.
      migrate: (persisted) => ({
        current: null,
        isDroppedDraftNoticePending:
          (persisted as { current?: unknown } | undefined)?.current != null,
      }),
      name: "espresso-cockpit-profile-draft",
      partialize: (state): StoredProfileDraftState => ({
        current: state.current,
        isDroppedDraftNoticePending: state.isDroppedDraftNoticePending,
      }),
      version: 1,
    },
  ),
);

/** The draft while it has unsaved changes, for components that only flag a waiting draft. */
export function selectWaitingDraft(state: ProfileDraftState) {
  return getWaitingDraft(state.current);
}
