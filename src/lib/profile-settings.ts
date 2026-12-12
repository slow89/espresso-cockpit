import { stopAtVolumeSpec, tankPreheatSpec, type FieldSpec } from "@/lib/profile-fields";
import { toNumber } from "@/lib/profile-step";
import type { WorkflowProfile } from "@/rest/types";

/** The profile-level numbers the ruler can bind to. */
export type ProfileFieldKey = "tank_temperature" | "target_volume";

export const BEVERAGE_TYPES = [
  { label: "Espresso", value: "espresso" },
  { label: "Pour-over", value: "pourover" },
  { label: "Manual", value: "manual" },
  { label: "Cleaning", value: "cleaning" },
  { label: "Calibrate", value: "calibrate" },
] as const;

export type BeverageType = (typeof BEVERAGE_TYPES)[number]["value"];

/** A Step count the machine can't hold: de1app and pyDE1 both stop at 20. */
export const MAX_STEPS = 20;

export function profileFieldSpec(field: ProfileFieldKey): FieldSpec {
  return field === "tank_temperature" ? tankPreheatSpec : stopAtVolumeSpec;
}

export function readProfileValue(profile: WorkflowProfile, field: ProfileFieldKey) {
  return toNumber(profile[field]);
}

/** The Bridge reads a missing or unknown beverage type as Espresso, so the editor does too. */
export function readBeverageType(profile: WorkflowProfile): BeverageType {
  const stored = profile.beverage_type?.toLowerCase();

  return BEVERAGE_TYPES.find((type) => type.value === stored)?.value ?? "espresso";
}

/** How many leading Steps count as preinfusion. */
export function readPreinfusionBoundary(profile: WorkflowProfile) {
  return toNumber(profile.target_volume_count_start);
}
