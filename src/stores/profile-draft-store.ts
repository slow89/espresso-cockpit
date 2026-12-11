import { z } from "zod";
import { create } from "zustand";
import { persist } from "zustand/middleware";

import {
  createStepKeys,
  discardDraftChanges,
  editBeverageType,
  editProfileValue,
  editStep,
  editStepName,
  editTextField,
  getWaitingDraft,
  openEditDraft,
  selectStep,
  type ProfileDraft,
  type ProfileTextField,
} from "@/lib/profile-draft";
import type { BeverageType, ProfileFieldKey } from "@/lib/profile-settings";
import { stepMemorySchema, type StepEdit } from "@/lib/profile-step-edits";
import { getProfileTitle } from "@/lib/workflow-utils";
import { workflowProfileSchema, type ProfileRecord, type WorkflowProfile } from "@/rest/types";

const storedProfileDraftSchema = z.object({
  base: workflowProfileSchema,
  draft: workflowProfileSchema,
  kind: z.literal("edit"),
  selectedStepKey: z.string(),
  source: z.object({ recordId: z.string(), title: z.string() }),
  stepKeys: z.array(z.string()),
  // Drafts stored before Steps remembered anything start with nothing remembered.
  stepMemory: z.record(z.string(), stepMemorySchema).default({}),
});

type StoredProfileDraftState = Pick<ProfileDraftState, "current" | "isDroppedDraftNoticePending">;

interface ProfileDraftState {
  current: ProfileDraft | null;
  /** A stored draft this build couldn't read was dropped, and the operator hasn't been told yet. */
  isDroppedDraftNoticePending: boolean;
  completeSave: (sourceId: string, savedFrom: WorkflowProfile, written: ProfileRecord) => void;
  discardChanges: () => void;
  dismissDroppedDraftNotice: () => void;
  editRecord: (record: ProfileRecord) => void;
  editStep: (stepKey: string, edit: StepEdit) => void;
  selectStep: (stepKey: string) => void;
  setBeverageType: (type: BeverageType) => void;
  setProfileValue: (field: ProfileFieldKey, value: number) => void;
  setStepName: (stepKey: string, name: string) => void;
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

/** Gives a version 1 draft one key per Step, with the first selected. */
function addStepKeys(stored: unknown) {
  if (typeof stored !== "object" || stored === null) {
    return stored ?? null;
  }

  const draft = (stored as { draft?: unknown }).draft;
  const stepKeys = createStepKeys(workflowProfileSchema.safeParse(draft).data?.steps?.length ?? 0);

  return { ...stored, selectedStepKey: stepKeys[0] ?? "", stepKeys };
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
        isDroppedDraftNoticePending: false,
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
        discardChanges: () => update(discardDraftChanges),
        dismissDroppedDraftNotice: () => set({ isDroppedDraftNoticePending: false }),
        editRecord: (record) => set(({ current }) => ({ current: openEditDraft(current, record) })),
        editStep: (stepKey, edit) => update((current) => editStep(current, stepKey, edit)),
        selectStep: (stepKey) => update((current) => selectStep(current, stepKey)),
        setBeverageType: (type) => update((current) => editBeverageType(current, type)),
        setProfileValue: (field, value) =>
          update((current) => editProfileValue(current, field, value)),
        setStepName: (stepKey, name) => update((current) => editStepName(current, stepKey, name)),
        setTextField: (field, value) => update((current) => editTextField(current, field, value)),
      };
    },
    {
      merge: (persisted, current) => ({ ...current, ...restoreStoredDraftState(persisted) }),
      // Version 1 drafts predate the Step editor and gain one key per Step. A draft stored under any
      // other version can't be read. `merge` checks what this returns.
      migrate: (persisted, version): StoredProfileDraftState => {
        const stored = persisted as
          | Partial<Record<keyof StoredProfileDraftState, unknown>>
          | undefined;

        if (version !== 1) {
          return { current: null, isDroppedDraftNoticePending: stored?.current != null };
        }

        return {
          current: addStepKeys(stored?.current) as ProfileDraft | null,
          isDroppedDraftNoticePending: stored?.isDroppedDraftNoticePending === true,
        };
      },
      name: "espresso-cockpit-profile-draft",
      partialize: (state): StoredProfileDraftState => ({
        current: state.current,
        isDroppedDraftNoticePending: state.isDroppedDraftNoticePending,
      }),
      version: 2,
    },
  ),
);

/** The draft while it has unsaved changes, for components that only flag a waiting draft. */
export function selectWaitingDraft(state: ProfileDraftState) {
  return getWaitingDraft(state.current);
}
