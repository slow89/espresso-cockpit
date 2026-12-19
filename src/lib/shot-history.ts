import type { ShotDetailRecord, ShotMeasurement, ShotRecord } from "@/rest/types";
import type { TelemetrySample } from "@/lib/telemetry";

import {
  getPostShotDurationSeconds,
  getPostShotFinalWeight,
  getShotReviewTelemetry,
} from "./dashboard-post-shot-summary";

export function adaptShotMeasurementsToTelemetry(
  measurements: ShotMeasurement[],
): TelemetrySample[] {
  return getShotReviewTelemetry(
    measurements.map(({ machine, scale }) => ({
      ...machine,
      state: machine.state.state,
      substate: machine.state.substate,
      elapsedSeconds: 0,
      shotElapsedSeconds: null,
      scaleTimestamp: scale?.timestamp,
      weight: scale?.weight ?? null,
      weightFlow: scale?.weightFlow ?? null,
    })),
  );
}

export function getShotDisplayTitle(shot: Pick<ShotRecord, "workflow"> | ShotDetailRecord) {
  return shot.workflow?.profile?.title ?? shot.workflow?.name ?? "Untitled shot";
}

export function getShotDurationSeconds(measurements: ShotMeasurement[]) {
  return getPostShotDurationSeconds(adaptShotMeasurementsToTelemetry(measurements));
}

export function getShotFinalWeight(
  measurements: ShotMeasurement[],
  telemetry = adaptShotMeasurementsToTelemetry(measurements),
) {
  const end = telemetry.at(-1);
  if (!end) return null;

  let weight = getPostShotFinalWeight(telemetry);
  let latest = Date.parse(end.timestamp);
  for (let i = measurements.length - 1; i >= 0; i--) {
    const { machine, scale } = measurements[i]!;
    if (machine.state.state === "espresso") break;
    if (scale?.weight == null || !Number.isFinite(scale.weight)) continue;
    const time = Date.parse(scale.timestamp);
    if (time > latest) {
      weight = scale.weight;
      latest = time;
    }
  }
  return weight;
}

export function getShotActualRatio(
  shot: Pick<ShotDetailRecord, "measurements" | "workflow">,
  finalWeight = getShotFinalWeight(shot.measurements),
) {
  const dose = shot.workflow?.context?.targetDoseWeight;

  if (
    dose == null ||
    finalWeight == null ||
    Number.isNaN(dose) ||
    Number.isNaN(finalWeight) ||
    dose <= 0
  ) {
    return null;
  }

  return finalWeight / dose;
}
