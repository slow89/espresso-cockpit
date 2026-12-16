import { z } from "zod";
import type { BagLibrary } from "../../src/lib/bags";
import type { ShotMeasurement, WorkflowRecord } from "../../src/rest/types";

export type PersonalBag = Extract<BagLibrary, { status: "ready" }>["bags"][number];
export const modeSchema = z.enum([
  "normal",
  "automatic",
  "correct",
  "unknown",
  "denied",
  "ignored",
  "staleRead",
]);
type ShotRequest = { path: string } & (
  | { method: "GET"; headers?: never; body?: never }
  | {
      method: "PATCH";
      headers: { Accept: "application/json"; "Content-Type": "application/json" };
      body: { shot: { coffee_bag_id: string } };
    }
);
type Remote = {
  id: string;
  coffee_bag_id?: string;
  grinder_model: string;
  grinder_setting: string;
  profile_title?: string | null;
  bean_weight?: number | null;
  drink_weight?: number | null;
  tags: string[];
  espresso_notes: string;
  telemetry: ShotMeasurement[];
};

export class ShotVisualizer {
  mode: z.infer<typeof modeSchema> = "normal";
  readonly undated = { id: "30000000-0000-4000-8000-000000000000", roast_date: null };
  readonly requests: ShotRequest[] = [];
  private uploads = new Map<
    string,
    {
      shotId: string;
      shot: Remote;
      origin: "empty" | "automatic" | "unknown" | "manual" | "confirmed";
    }
  >();
  private personal = new Map<string, PersonalBag & { canonical_coffee_bag_id: string }>();

  upload(
    shotId: string,
    workflow: WorkflowRecord,
    measurements: ShotMeasurement[],
    chosen?: PersonalBag,
  ) {
    const id = "10000000-0000-4000-8000-" + String(this.uploads.size + 1).padStart(12, "0");
    if (chosen && !this.personal.has(chosen.id))
      this.personal.set(chosen.id, {
        ...chosen,
        canonical_coffee_bag_id:
          "20000000-0000-4000-8000-" + String(this.personal.size).padStart(12, "0"),
      });
    const shot: Remote = {
      id,
      grinder_model: "Fixture mill",
      grinder_setting: "4.2",
      profile_title: workflow.profile?.title,
      bean_weight: workflow.context?.targetDoseWeight,
      drink_weight: measurements.at(-1)?.scale?.weight ?? 36,
      tags: ["morning"],
      espresso_notes: "Stone fruit",
      telemetry: structuredClone(measurements),
    };
    if (this.mode === "automatic" || this.mode === "unknown")
      Object.assign(shot, { coffee_bag_id: this.undated.id, roast_date: null });
    if (this.mode === "correct") shot.coffee_bag_id = chosen?.id;
    const origin =
      this.mode === "unknown" || this.mode === "automatic"
        ? this.mode
        : shot.coffee_bag_id
          ? "manual"
          : "empty";
    this.uploads.set(id, { shotId, shot, origin });
    return { type: "shotUploaded", shotId, visualizerId: id } as const;
  }

  edit(id: string, bagId: string) {
    const entry = this.uploads.get(id)!;
    entry.shot.coffee_bag_id = bagId;
    entry.origin = "manual";
  }

  receipt(id: string) {
    const entry = this.uploads.get(id);
    return entry && { shotId: entry.shotId, origin: entry.origin };
  }

  request(input: ShotRequest) {
    this.requests.push(input);
    const entry = this.uploads.get(input.path.slice("/shots/".length));
    if (!entry) return { status: 404 };
    const { shot } = entry;
    if (input.method === "GET") return { status: 200, body: { ...shot } };
    if (this.mode === "denied") return { status: 403 };
    const bag = this.personal.get(input.body.shot.coffee_bag_id);
    if (!bag || (entry.origin !== "empty" && entry.origin !== "automatic")) return { status: 422 };
    const result = {
      ...shot,
      coffee_bag_id: bag.id,
      bean_brand: bag.roaster,
      bean_type: bag.name,
      roast_date: bag.roastDate,
      roast_level: "Medium",
      canonical_coffee_bag_id: bag.canonical_coffee_bag_id,
    };
    if (this.mode === "ignored") return { status: 200, body: { ...shot } };
    if (this.mode !== "staleRead") {
      entry.shot = result;
      entry.origin = "confirmed";
    }
    return { status: 200, body: result };
  }

  inspect() {
    return Array.from(this.uploads.values(), (entry) => entry.shot);
  }
}
