import { getSelectedStepIndex, type ProfileDraft } from "@/lib/profile-draft";
import { nudgeByCoarseStep } from "@/lib/profile-fields";
import { profileFieldSpec, readProfileValue, type ProfileFieldKey } from "@/lib/profile-settings";
import {
  getStepName,
  isStepFieldShown,
  readStepValue,
  stepFieldSpec,
  type StepFieldKey,
} from "@/lib/profile-step";
import { useProfileDraftStore } from "@/stores/profile-draft-store";

import { Ruler, type RulerBinding } from "./ruler";

/** The value the ruler changes: one of the selected Step's, or one of the profile's own. */
export type RulerTarget =
  | { field: StepFieldKey; kind: "step" }
  | { field: ProfileFieldKey; kind: "profile" };

interface EditorRulerProps {
  current: ProfileDraft;
  target: RulerTarget;
}

/** The ruler, bound to the chosen value. Edits land in the Profile Draft only. */
export function EditorRuler({ current, target }: EditorRulerProps) {
  const editStep = useProfileDraftStore((state) => state.editStep);
  const setProfileValue = useProfileDraftStore((state) => state.setProfileValue);
  const binding = readBinding(current, target);

  function write(draft: ProfileDraft, value: number) {
    if (target.kind === "profile") {
      setProfileValue(target.field, value);
    } else {
      const stepKey = draft.stepKeys[getSelectedStepIndex(draft)];

      if (stepKey) {
        editStep(stepKey, { field: target.field, kind: "value", value });
      }
    }
  }

  // Hold-to-repeat fires from timers, so each press reads the latest value from the store.
  const handleNudge = (direction: 1 | -1) => {
    const latest = useProfileDraftStore.getState().current;
    const bound = latest && readBinding(latest, target);

    if (!latest || !bound) {
      return false;
    }

    const next = nudgeByCoarseStep(bound.spec, bound.value, direction);

    if (next !== bound.value) {
      write(latest, next);
    }

    return direction > 0 ? next < bound.spec.max : next > bound.spec.min;
  };

  return (
    <Ruler binding={binding} onChange={(value) => write(current, value)} onNudge={handleNudge} />
  );
}

function readBinding(current: ProfileDraft, target: RulerTarget): RulerBinding | null {
  if (target.kind === "profile") {
    return {
      context: "Profile",
      spec: profileFieldSpec(target.field),
      value: readProfileValue(current.draft, target.field),
    };
  }

  const index = getSelectedStepIndex(current);
  const step = current.draft.steps?.[index];

  if (!step || !isStepFieldShown(step, target.field)) {
    return null;
  }

  return {
    context: getStepName(step, index),
    spec: stepFieldSpec(step, target.field),
    value: readStepValue(step, target.field),
  };
}
