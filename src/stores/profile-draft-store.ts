import { z } from "zod";
import { create } from "zustand";
import { persist } from "zustand/middleware";

import {
  createStepKeys,
  editStepName,
  editStepValue,
  editTextField,
  openEditDraft,
  selectStep,
  type ProfileDraft,
  type ProfileTextField,
} from "@/lib/profile-draft";
import type { StepFieldKey } from "@/lib/profile-fields";
import { getProfileTitle } from "@/lib/workflow-utils";
import { workflowProfileSchema, type ProfileRecord, type WorkflowProfile } from "@/rest/types";

const storedProfileDraftSchema = z.object({
  base: workflowProfileSchema,
  draft: workflowProfileSchema,
  kind: z.literal("edit"),
  selectedStepKey: z.string(),
  source: z.object({ recordId: z.string(), title: z.string() }),
  stepKeys: z.array(z.string()),
});

interface ProfileDraftState {
  current: ProfileDraft | null;
  completeSave: (sourceId: string, savedFrom: WorkflowProfile, written: ProfileRecord) => void;
  editRecord: (record: ProfileRecord) => void;
  selectStep: (stepKey: string) => void;
  setStepName: (stepKey: string, name: string) => void;
  setStepValue: (stepKey: string, field: StepFieldKey, value: number) => void;
  setTextField: (field: ProfileTextField, value: string) => void;
}

/**
 * The one Profile Draft, kept on the tablet so leaving the editor, sleep, a reload, or a redeploy
 * can't lose it. It's never written to the Bridge.
 */
export const useProfileDraftStore = create<ProfileDraftState>()(
  persist(
    (set) => {
      const update = (edit: (current: ProfileDraft) => ProfileDraft) =>
        set(({ current }) => ({ current: current && edit(current) }));

      return {
        current: null,
        // The base and the source move to what the Bridge wrote, which is a new record after a
        // Revision. The draft moves too, unless it was edited while the save was in flight, in
        // which case those edits stay unsaved on top of the new base. A draft of another profile,
        // opened while the save was in flight, is left alone.
        completeSave: (sourceId, savedFrom, written) =>
          update((current) =>
            current.source.recordId === sourceId
              ? {
                  ...current,
                  base: written.profile,
                  draft: current.draft === savedFrom ? written.profile : current.draft,
                  source: { recordId: written.id, title: getProfileTitle(written.profile) },
                }
              : current,
          ),
        editRecord: (record) => set(({ current }) => ({ current: openEditDraft(current, record) })),
        selectStep: (stepKey) => update((current) => selectStep(current, stepKey)),
        setStepName: (stepKey, name) => update((current) => editStepName(current, stepKey, name)),
        setStepValue: (stepKey, field, value) =>
          update((current) => editStepValue(current, stepKey, field, value)),
        setTextField: (field, value) => update((current) => editTextField(current, field, value)),
      };
    },
    {
      merge: (persisted, current) => ({
        ...current,
        current:
          storedProfileDraftSchema.safeParse(
            (persisted as { current?: unknown } | undefined)?.current,
          ).data ?? null,
      }),
      // Version 1 drafts predate the Step editor: they gain one key per Step.
      migrate: (persisted, version) => {
        const stored = (persisted as { current?: Record<string, unknown> | null } | undefined)
          ?.current;
        if (version !== 1 || !stored) {
          return persisted;
        }

        const steps = workflowProfileSchema.safeParse(stored.draft).data?.steps ?? [];
        const stepKeys = createStepKeys(steps.length);

        return { current: { ...stored, selectedStepKey: stepKeys[0] ?? "", stepKeys } };
      },
      name: "espresso-cockpit-profile-draft",
      partialize: (state) => ({ current: state.current }),
      version: 2,
    },
  ),
);
