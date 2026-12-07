import { getSelectedStepIndex, type ProfileDraft } from "@/lib/profile-draft";
import {
  getStepName,
  nudgeByCoarseStep,
  readStepValue,
  stepFieldSpec,
  type StepFieldKey,
} from "@/lib/profile-fields";
import { useProfileDraftStore } from "@/stores/profile-draft-store";

import { Ruler } from "./ruler";

interface StepRulerProps {
  boundField: StepFieldKey;
  current: ProfileDraft;
  /** False while the panel shows Profile settings, which have no numbers yet. */
  isBound: boolean;
}

/** The ruler, bound to the selected Step's chosen value. Edits land in the Profile Draft only. */
export function StepRuler({ boundField, current, isBound }: StepRulerProps) {
  const setStepValue = useProfileDraftStore((state) => state.setStepValue);
  const index = getSelectedStepIndex(current);
  const step = current.draft.steps?.[index];
  const stepKey = current.stepKeys[index];

  if (!isBound || !step || !stepKey) {
    return <Ruler binding={null} onChange={() => undefined} onNudge={() => false} />;
  }

  // Hold-to-repeat fires from timers, so each press reads the latest value from the store.
  const handleNudge = (direction: 1 | -1) => {
    const latest = useProfileDraftStore.getState().current;
    const latestStep = latest?.draft.steps?.[latest.stepKeys.indexOf(stepKey)];

    if (!latestStep) {
      return false;
    }

    const spec = stepFieldSpec(latestStep, boundField);
    const value = readStepValue(latestStep, boundField);
    const next = nudgeByCoarseStep(spec, value, direction);

    if (next !== value) {
      setStepValue(stepKey, boundField, next);
    }

    return direction > 0 ? next < spec.max : next > spec.min;
  };

  return (
    <Ruler
      binding={{
        context: getStepName(step, index),
        spec: stepFieldSpec(step, boundField),
        value: readStepValue(step, boundField),
      }}
      onChange={(value) => setStepValue(stepKey, boundField, value)}
      onNudge={handleNudge}
    />
  );
}
