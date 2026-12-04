import { z } from "zod";
import { create } from "zustand";
import { persist } from "zustand/middleware";

import {
  editTextField,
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

interface ProfileDraftState {
  current: ProfileDraft | null;
  completeSave: (savedFrom: WorkflowProfile, written: WorkflowProfile) => void;
  editRecord: (record: ProfileRecord) => void;
  setTextField: (field: ProfileTextField, value: string) => void;
}

/**
 * The one Profile Draft, kept on the tablet so leaving the editor, sleep, a reload, or a redeploy
 * can't lose it. It's never written to the Bridge.
 */
export const useProfileDraftStore = create<ProfileDraftState>()(
  persist(
    (set) => ({
      current: null,
      // The base moves to what the Bridge wrote. The draft does too, unless it was edited while the
      // save was in flight, in which case those edits stay unsaved on top of the new base.
      completeSave: (savedFrom, written) =>
        set(({ current }) => ({
          current: current && {
            ...current,
            base: written,
            draft: current.draft === savedFrom ? written : current.draft,
            source: { ...current.source, title: getProfileTitle(written) },
          },
        })),
      editRecord: (record) => set(({ current }) => ({ current: openEditDraft(current, record) })),
      setTextField: (field, value) =>
        set(({ current }) => ({ current: current && editTextField(current, field, value) })),
    }),
    {
      merge: (persisted, current) => ({
        ...current,
        current:
          storedProfileDraftSchema.safeParse(
            (persisted as { current?: unknown } | undefined)?.current,
          ).data ?? null,
      }),
      name: "espresso-cockpit-profile-draft",
      partialize: (state) => ({ current: state.current }),
      version: 1,
    },
  ),
);
