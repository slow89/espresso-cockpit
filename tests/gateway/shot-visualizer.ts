import { z } from "zod";
import type { ShotMeasurement, WorkflowRecord } from "../../src/rest/types";
import type { SimulatedBagLibrary } from "./bags";
import { fixtureFile } from "./shot-fixture";

export type PersonalBag = Pick<
  Extract<SimulatedBagLibrary, { status: "ready" }>["bags"][number],
  "id" | "name" | "roaster" | "roastDate" | "roastLevel"
>;
export type Selection = { machine: string; account: string; bag: PersonalBag };
export const modeSchema = z.enum([
  "normal",
  "loseResponse",
  "automatic",
  "correct",
  "unknown",
  "denied",
  "ignored",
  "staleRead",
  "missingClearRead",
]);
type ShotRequest = { path: string } & (
  | { method: "GET"; headers?: never; body?: never }
  | {
      method: "PATCH";
      headers: { Accept: "application/json"; "Content-Type": "application/json" };
      body: { shot: { coffee_bag_id: string | null } };
    }
);
type Remote = {
  id: string;
  coffee_bag_id?: string | null;
  grinder_model?: string;
  grinder_setting?: string;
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
  readonly uploadedBag: PersonalBag = {
    id: this.undated.id,
    name: "Undated upload",
    roaster: "Visualizer",
    roastDate: null,
    roastLevel: undefined,
  };
  readonly requests: ShotRequest[] = [];
  private uploads = new Map<
    string,
    {
      shotId: string;
      shot: Remote;
      scope?: Pick<Selection, "account" | "machine">;
      revision: number;
      selection?: Selection;
      origin: "empty" | "automatic" | "unknown" | "manual" | "confirmed";
    }
  >();
  private canonicalIds = new Map<string, string>();

  private readonly file;

  constructor(directory?: string) {
    if (!directory) return;
    this.file = fixtureFile<ReturnType<ShotVisualizer["records"]>>(directory, "visualizer");
    const records = this.file.read();
    if (records) {
      this.requests = records.requests;
      this.uploads = records.uploads;
      this.canonicalIds = records.canonicalIds;
    }
  }

  private records() {
    return { requests: this.requests, uploads: this.uploads, canonicalIds: this.canonicalIds };
  }

  reset() {
    this.requests.length = 0;
    this.uploads.clear();
    this.canonicalIds.clear();
    this.mode = "normal";
    this.file?.write(this.records());
  }

  upload(
    shotId: string,
    workflow: WorkflowRecord,
    measurements: ShotMeasurement[],
    selection?: Selection,
    scope: Pick<Selection, "account" | "machine"> | undefined = selection,
  ) {
    const id = "10000000-0000-4000-8000-" + String(this.uploads.size + 1).padStart(12, "0");
    const chosen = selection && this.bagFields(selection.bag);
    const shot: Remote = {
      id,
      grinder_model: workflow.context?.grinderModel ?? undefined,
      grinder_setting: workflow.context?.grinderSetting ?? undefined,
      profile_title: workflow.profile?.title,
      bean_weight: workflow.context?.targetDoseWeight,
      drink_weight: measurements.at(-1)?.scale?.weight ?? 36,
      tags: ["morning"],
      espresso_notes: "Stone fruit",
      telemetry: structuredClone(measurements),
    };
    if (this.mode === "automatic" || this.mode === "unknown")
      Object.assign(shot, this.bagFields(this.uploadedBag));
    if (this.mode === "correct" && chosen) Object.assign(shot, chosen);
    const origin =
      this.mode === "unknown" || this.mode === "automatic"
        ? this.mode
        : shot.coffee_bag_id
          ? "manual"
          : "empty";
    this.uploads.set(id, {
      shotId,
      shot,
      origin,
      selection,
      scope: scope && { machine: scope.machine, account: scope.account },
      revision: 0,
    });
    this.file?.write(this.records());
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
    if (
      !entry ||
      library.status !== "ready" ||
      library.account !== entry.scope?.account ||
      library.machine !== entry.scope.machine
    )
      return;
    const bag = library.bags.find((candidate) => candidate.id === bagId);
    if (!bag) return;
    Object.assign(entry.shot, this.bagFields(bag));
    entry.origin = "manual";
    entry.revision++;
    this.file?.write(this.records());
  }

  receipt(id: string) {
    const entry = this.uploads.get(id);
    return (
      entry && {
        shotId: entry.shotId,
        origin: entry.origin,
        revision: entry.revision,
        bagId: entry.shot.coffee_bag_id ?? null,
      }
    );
  }

  request(input: ShotRequest, correction?: { revision: number; bag: PersonalBag | null }) {
    this.requests.push(input);
    const result = this.respond(input, correction);
    this.file?.write(this.records());
    return result;
  }

  private respond(input: ShotRequest, correction?: { revision: number; bag: PersonalBag | null }) {
    const entry = this.uploads.get(input.path.slice("/shots/".length));
    if (!entry) return { status: 404 };
    const { shot } = entry;
    if (input.method === "GET") {
      const body = { ...shot };
      if (this.mode === "missingClearRead" && body.coffee_bag_id === null)
        delete body.coffee_bag_id;
      return { status: 200, body };
    }
    if (this.mode === "denied") return { status: 403 };
    const bagId = input.body.shot.coffee_bag_id;
    const bag = correction ? correction.bag : entry.selection?.bag;
    if (
      correction
        ? correction.revision !== entry.revision
        : !bag || (entry.origin !== "empty" && entry.origin !== "automatic")
    )
      return { status: 409 };
    if ((bag?.id ?? null) !== bagId) return { status: 422 };
    const result = { ...shot, coffee_bag_id: bagId };
    if (bag) Object.assign(result, this.bagFields(bag));
    else
      for (const key of [
        "canonical_coffee_bag_id",
        "bean_brand",
        "bean_type",
        "roast_level",
        "roast_date",
      ])
        Reflect.deleteProperty(result, key);
    if (this.mode === "ignored") return { status: 200, body: { ...shot } };
    if (this.mode !== "staleRead") {
      entry.shot = result;
      entry.origin = correction ? "manual" : "confirmed";
      entry.revision++;
    }
    return { status: 200, body: result };
  }

  inspect() {
    return Array.from(this.uploads.values(), (entry) => entry.shot);
  }
}
