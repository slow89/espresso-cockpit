import { z } from "zod";
import type { ShotMeasurement, WorkflowRecord } from "../../src/rest/types";
import type { SimulatedBagLibrary } from "./bags";

type PersonalBag = Extract<SimulatedBagLibrary, { status: "ready" }>["bags"][number];
export type Selection = { machine: string; account: string; bag: PersonalBag };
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
      selection?: Selection;
      origin: "empty" | "automatic" | "unknown" | "manual" | "confirmed";
    }
  >();
  private canonicalIds = new Map<string, string>();

  upload(
    shotId: string,
    workflow: WorkflowRecord,
    measurements: ShotMeasurement[],
    selection?: Selection,
  ) {
    const id = "10000000-0000-4000-8000-" + String(this.uploads.size + 1).padStart(12, "0");
    const chosen = selection && this.bagFields(selection.bag);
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
    if (this.mode === "correct" && chosen) Object.assign(shot, chosen);
    const origin =
      this.mode === "unknown" || this.mode === "automatic"
        ? this.mode
        : shot.coffee_bag_id
          ? "manual"
          : "empty";
    this.uploads.set(id, { shotId, shot, origin, selection });
    return { type: "shotUploaded", shotId, visualizerId: id } as const;
  }

  private bagFields(bag: PersonalBag) {
    let canonicalId = this.canonicalIds.get(bag.id);
    if (!canonicalId) {
      canonicalId = "20000000-0000-4000-8000-" + String(this.canonicalIds.size).padStart(12, "0");
      this.canonicalIds.set(bag.id, canonicalId);
    }
    return {
      coffee_bag_id: bag.id,
      bean_brand: bag.roaster,
      bean_type: bag.name,
      roast_date: bag.roastDate,
      roast_level: bag.roastLevel,
      canonical_coffee_bag_id: canonicalId,
    };
  }

  edit(id: string, bagId: string, library: SimulatedBagLibrary) {
    const entry = this.uploads.get(id);
    if (!entry || library.status !== "ready" || library.account !== entry.selection?.account)
      return;
    const bag = library.bags.find((candidate) => candidate.id === bagId);
    if (!bag) return;
    Object.assign(entry.shot, this.bagFields(bag));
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
    const bagId = input.body.shot.coffee_bag_id;
    const bag = entry.selection?.bag;
    if (!bag || bag.id !== bagId || (entry.origin !== "empty" && entry.origin !== "automatic"))
      return { status: 422 };
    const result = { ...shot, ...this.bagFields(bag) };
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
