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
  rebaseAfterSave,
  selectStep,
  type ProfileDraft,
  type ProfileTextField,
  type SheetTarget,
} from "@/lib/profile-draft";
import type { BeverageType, ProfileFieldKey } from "@/lib/profile-settings";
import { stepMemorySchema, type StepEdit } from "@/lib/profile-step-edits";
import {
  addStepAfter,
  deleteStep,
  duplicateStep,
  moveDivider,
  moveStep,
  restoreDeletedStep,
  type StepDeletion,
} from "@/lib/profile-step-structure";
import { workflowProfileSchema, type ProfileRecord } from "@/rest/types";

const draftFields = z.object({
  workflowOnly: z.boolean().optional(),
  base: workflowProfileSchema,
  baseStepKeys: z.array(z.string()).optional(),
  draft: workflowProfileSchema,
  selectedStepKey: z.string(),
  stepKeys: z.array(z.string()),
  stepKeysMinted: z.number().int().nonnegative().optional(),
  // Drafts stored before Steps remembered anything start with nothing remembered.
  stepMemory: z.record(z.string(), stepMemorySchema).default({}),
});

const storedProfileDraftSchema = z
  .discriminatedUnion("kind", [
    draftFields.extend({ kind: z.literal("new"), source: z.null() }),
    draftFields.extend({
      kind: z.enum(["edit", "fork"]),
      source: z.object({ recordId: z.string(), title: z.string() }),
    }),
  ])
  // Drafts stored before Steps could be reordered lined base Steps up by index, and issued no key
  // past the ones they hold.
  .transform(({ baseStepKeys, stepKeysMinted, ...stored }): ProfileDraft => {
    const baseKeys = baseStepKeys ?? createStepKeys(stored.base.steps?.length ?? 0);

    return {
      ...stored,
      baseStepKeys: baseKeys,
      stepKeysMinted: stepKeysMinted ?? highestKeyNumber([...stored.stepKeys, ...baseKeys]),
    };
  })
  .refine(
    (stored) =>
      areKeysFor(stored.stepKeys, stored.draft.steps) &&
      areKeysFor(stored.baseStepKeys, stored.base.steps) &&
      highestKeyNumber([...stored.stepKeys, ...stored.baseStepKeys]) <= stored.stepKeysMinted,
  );

/** One distinct key per Step. */
function areKeysFor(keys: string[], steps: unknown[] | undefined) {
  return keys.length === (steps?.length ?? 0) && new Set(keys).size === keys.length;
}

function highestKeyNumber(keys: string[]) {
  return Math.max(0, ...keys.map((key) => Number(/^s(\d+)$/.exec(key)?.[1] ?? 0)));
}

type StoredProfileDraftState = Pick<ProfileDraftState, "current" | "isDroppedDraftNoticePending">;

interface ProfileDraftState {
  current: ProfileDraft | null;
  /** The merge note only belongs to this base and isn't persisted. */
  mergedBase?: ProfileDraft["base"];
  /** A stored draft this build couldn't read was dropped, and the operator hasn't been told yet. */
  isDroppedDraftNoticePending: boolean;
  addStepAfter: (stepKey: string) => void;
  completeSave: (savedFrom: ProfileDraft, written: ProfileRecord) => void;
  /** Returns what Undo needs, or null when the Step couldn't be deleted. */
  deleteStep: (stepKey: string) => StepDeletion | null;
  discardChanges: () => void;
  dismissDroppedDraftNotice: () => void;
  duplicateStep: (stepKey: string) => void;
  editStep: (stepKey: string, edit: StepEdit) => void;
  moveDivider: (by: -1 | 1) => void;
  moveStep: (stepKey: string, by: -1 | 1) => void;
  openDraft: (next: ProfileDraft, sheet?: SheetTarget | null) => void;
  sheet: SheetTarget | null;
  setSheet: (sheet: SheetTarget | null) => void;
  /** Returns whether the Step came back. It doesn't once the Steps have changed since. */
  restoreDeletedStep: (deletion: StepDeletion) => boolean;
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
    (set, get) => {
      const update = (edit: (current: ProfileDraft) => ProfileDraft) =>
        set(({ current }) => ({ current: current && edit(current) }));

      return {
        current: null,
        isDroppedDraftNoticePending: false,
        addStepAfter: (stepKey) => update((current) => addStepAfter(current, stepKey)),
        completeSave: (savedFrom, written) =>
          update((current) => rebaseAfterSave(current, savedFrom, written)),
        deleteStep: (stepKey) => {
          const current = get().current;
          const deleted = current && deleteStep(current, stepKey);

          if (deleted) {
            set({ current: deleted.draft });
          }

          return deleted?.deletion ?? null;
        },
        discardChanges: () => update(discardDraftChanges),
        dismissDroppedDraftNotice: () => set({ isDroppedDraftNoticePending: false }),
        duplicateStep: (stepKey) => update((current) => duplicateStep(current, stepKey)),
        editStep: (stepKey, edit) => update((current) => editStep(current, stepKey, edit)),
        moveDivider: (by) => update((current) => moveDivider(current, by)),
        moveStep: (stepKey, by) => update((current) => moveStep(current, stepKey, by)),
        openDraft: (next, sheet = null) => set({ current: next, mergedBase: undefined, sheet }),
        sheet: null,
        setSheet: (sheet) => set({ sheet }),
        restoreDeletedStep: (deletion) => {
          const current = get().current;
          const restored = current && restoreDeletedStep(current, deletion);

          if (restored) {
            set({ current: restored });
          }

          return Boolean(restored);
        },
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

export function selectWaitingRecordId(state: ProfileDraftState) {
  const waiting = selectWaitingDraft(state);

  return waiting?.kind === "edit" ? waiting.source.recordId : null;
}
