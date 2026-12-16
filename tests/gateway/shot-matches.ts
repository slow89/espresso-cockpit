import { randomUUID } from "node:crypto";
import { z } from "zod";
import { minimumPostShotSummarySeconds } from "../../src/lib/dashboard-post-shot-summary";
import type { ShotBagChange, ShotBagView } from "../../src/lib/shot-bags";
import { getShotDurationSeconds } from "../../src/lib/shot-history";
import { isVisualizerEnabled } from "../../src/lib/visualizer";
import type {
  MachineSnapshot,
  ScaleSnapshot,
  ShotMeasurement,
  ShotListResponse,
  WorkflowRecord,
} from "../../src/rest/types";
import type { SimulatedBagLibrary } from "./bags";
import type { GatewayScenarioState } from "./scenarios";
import { type PersonalBag, type Selection, ShotVisualizer } from "./shot-visualizer";

type Library = Extract<SimulatedBagLibrary, { status: "ready" }>;
type Match = Pick<Selection, "machine" | "account"> & {
  extractionId: string;
  shotId: string | null;
  visualizerId?: string;
  revision: number;
  version: string;
  status: ShotBagView["status"];
  bag: PersonalBag | null;
  intent?: { bag: PersonalBag; editId: string };
  undo?: { previous: PersonalBag | null; editId: string };
};
const pair = z.object({
  type: z.enum(["shotUploaded", "shotBackSynced"]),
  shotId: z.string().min(1),
  visualizerId: z.uuid(),
});
const inScope = (match: Match, library: SimulatedBagLibrary): library is Library =>
  library.status === "ready" &&
  match.machine === library.machine &&
  match.account === library.account;

function uploadMeasurements(measurements: ShotMeasurement[], threshold: number) {
  const frames: ShotMeasurement[] = [];
  for (const measurement of measurements) {
    const { substate } = measurement.machine.state;
    if (substate === "preinfusion" || substate === "pouring") frames.push(measurement);
    else if (frames.length) break;
  }
  if (!frames.length) return;
  const start = Date.parse(frames[0].machine.timestamp);
  const end = Date.parse(frames.at(-1)!.machine.timestamp);
  if ((end - start) / 1000 >= threshold) return frames;
}

export class ShotMatches {
  readonly visualizer = new ShotVisualizer();
  private extraction?: { match?: Match; workflow: WorkflowRecord; measurements: ShotMeasurement[] };
  private matches = new Map<string, Match>();
  private saved = new Map<string, Match>();
  private events: z.infer<typeof pair>[] = [];
  private sequence = 0;
  holdSave = false;
  private waiting: (() => void)[] = [];

  constructor(private readonly assigned?: (id: string) => void) {}

  get extractionId() {
    return this.extraction?.match?.extractionId;
  }

  start(library: SimulatedBagLibrary, workflow: WorkflowRecord) {
    let match: Match | undefined;
    if (library.status === "ready") {
      const bag = library.bags.find((candidate) => candidate.id === library.activeId) ?? null;
      match = {
        extractionId: randomUUID(),
        shotId: null,
        machine: library.machine,
        account: library.account,
        bag: structuredClone(bag),
        status: "pending",
        version: randomUUID(),
        revision: 0,
      };
    }
    this.extraction = { match, workflow: structuredClone(workflow), measurements: [] };
  }

  record(machine: MachineSnapshot, scale: ScaleSnapshot | null) {
    if (machine.state.state === "espresso")
      this.extraction?.measurements.push(structuredClone({ machine, scale }));
  }

  save(state: GatewayScenarioState) {
    if (!this.extraction) return;
    const { match, measurements, workflow } = this.extraction;
    this.extraction = undefined;
    if ((getShotDurationSeconds(measurements) ?? 0) < minimumPostShotSummarySeconds) return;
    const settings = state.visualizerSettings;
    const frames = isVisualizerEnabled(settings)
      ? uploadMeasurements(measurements, settings.LengthThreshold ?? 5)
      : undefined;
    if (frames && match) this.matches.set(match.extractionId, match);
    const persist = () => {
      const id = "brew-" + ++this.sequence;
      const summary = {
        id,
        extractionId: frames ? match?.extractionId : undefined,
        timestamp: measurements[0].machine.timestamp,
        workflow,
      };
      state.shots.items.unshift(summary);
      state.shots.total++;
      state.shotDetails[id] = { ...summary, measurements };
      if (!frames) return;
      if (match) {
        match.shotId = id;
        this.saved.set(id, match);
      }
      const selection = match?.bag
        ? { machine: match.machine, account: match.account, bag: match.bag }
        : undefined;
      const event = this.visualizer.upload(id, workflow, frames, selection, match);
      this.events.push(event);
      return event;
    };
    if (!this.holdSave) return persist();
    this.waiting.push(persist);
  }

  release() {
    this.holdSave = false;
    for (const persist of this.waiting.splice(0)) persist();
  }

  private refresh(match: Match, library: Library) {
    if (!match.visualizerId) return;
    const receipt = this.visualizer.receipt(match.visualizerId);
    if (!receipt || receipt.revision === match.revision) return;
    match.revision = receipt.revision;
    match.version = randomUUID();
    match.undo = undefined;
    match.intent = undefined;
    match.bag = library.bags.find((b) => b.id === receipt.bagId) ?? null;
    match.status = "review";
  }

  views(library: SimulatedBagLibrary): ShotBagView[] {
    const result: ShotBagView[] = [];
    for (const match of this.matches.values()) {
      if (!inScope(match, library)) continue;
      this.refresh(match, library);
      result.push({
        extractionId: match.extractionId,
        shotId: match.shotId,
        version: match.version,
        status: match.status,
        bagId: match.intent?.bag.id ?? match.bag?.id ?? null,
        name: match.intent?.bag.name ?? match.bag?.name ?? null,
        undoId: match.undo?.editId,
      });
    }
    return result;
  }

  change(input: ShotBagChange, library: SimulatedBagLibrary) {
    const match = this.matches.get(input.extractionId);
    if (!match || !inScope(match, library)) return false;
    this.refresh(match, library);
    if (input.version !== match.version) return false;
    if (input.action === "undo") {
      if (match.undo?.editId !== input.editId || !match.visualizerId) return false;
      return this.write(match, library, match.undo.previous, "undo");
    }
    const bag = library.bags.find((b) => b.id === input.bagId && !b.archived);
    if (!bag) return false;
    if (!match.visualizerId) {
      if (match.status !== "pending") return false;
      match.intent = { bag, editId: input.editId };
      match.version = randomUUID();
      return true;
    }
    if (match.status === "linked" && match.bag?.id === bag.id) return true;
    return this.write(match, library, bag, "assign", input.editId);
  }

  receive(event: unknown, library: SimulatedBagLibrary) {
    const parsed = pair.safeParse(event);
    if (!parsed.success) return;
    const { shotId, visualizerId, type } = parsed.data;
    const match = this.saved.get(shotId);
    if (!match || !inScope(match, library) || match.status === "review") return;
    if (type === "shotBackSynced" && !match.visualizerId) return;
    const receipt = this.visualizer.receipt(visualizerId);
    if (receipt?.shotId !== shotId || (match.visualizerId && match.visualizerId !== visualizerId)) {
      match.status = "review";
      match.undo = undefined;
      match.intent = undefined;
      match.version = randomUUID();
      return;
    }
    match.visualizerId = visualizerId;
    if (!match.bag && !match.intent && match.status === "pending") {
      match.bag =
        library.bags.find((b) => b.id === receipt.bagId) ??
        (receipt.bagId === this.visualizer.undated.id ? this.visualizer.uploadedBag : null);
      match.revision = receipt.revision;
      match.status = receipt.bagId ? "review" : "unassigned";
      match.version = randomUUID();
      return;
    }
    const intent = match.intent;
    this.write(
      match,
      library,
      intent?.bag ?? match.bag,
      intent ? "queued" : type === "shotUploaded" ? "automatic" : "sync",
      intent?.editId,
    );
  }

  private write(
    match: Match,
    library: Library,
    bag: PersonalBag | null,
    action: "assign" | "queued" | "undo" | "automatic" | "sync",
    editId?: string,
  ) {
    const id = match.visualizerId!;
    const receipt = this.visualizer.receipt(id);
    if (!receipt || receipt.shotId !== match.shotId) return false;
    const path = "/shots/" + id;
    const read = () => this.visualizer.request({ method: "GET", path }).body;
    const shot = read();
    const manual = action === "assign" || action === "undo" || action === "queued";
    const target = bag?.id ?? null;
    if (
      !manual &&
      match.status !== "pending" &&
      receipt.revision === match.revision &&
      shot?.id === id &&
      (match.status === "unconfirmed" || (shot.coffee_bag_id ?? null) === target)
    )
      return true;
    match.intent = undefined;
    match.version = randomUUID();
    if (!shot || shot.id !== id) {
      match.status = "unconfirmed";
      match.undo = undefined;
      return false;
    }
    if (receipt.revision !== match.revision) {
      this.refresh(match, library);
      return false;
    }
    if (!manual && (shot.coffee_bag_id ?? null) === target) {
      if (match.status === "pending") match.status = bag ? "linked" : "unassigned";
      return true;
    }
    const uploaded = this.visualizer.uploadedBag;
    const previous =
      shot.coffee_bag_id === uploaded.id
        ? uploaded
        : (library.bags.find((b) => b.id === shot.coffee_bag_id) ?? null);
    if (
      (action !== "assign" &&
        action !== "undo" &&
        (action === "sync" ||
          match.status !== "pending" ||
          (receipt.origin !== "empty" && receipt.origin !== "automatic"))) ||
      (bag && action !== "undo" && !library.bags.some((b) => b.id === target && !b.archived)) ||
      (manual && shot.coffee_bag_id && !previous)
    ) {
      match.status = "review";
      match.undo = undefined;
      if (manual) match.bag = previous;
      return false;
    }
    match.undo = undefined;
    const result = this.visualizer.request(
      {
        method: "PATCH",
        path,
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: { shot: { coffee_bag_id: target } },
      },
      manual ? { revision: match.revision, bag } : undefined,
    );
    if (result.status === 401 || result.status === 403) {
      match.status = "access";
      return false;
    }
    const saved = read();
    const applied =
      result.status === 200 &&
      result.body?.id === id &&
      result.body.coffee_bag_id === target &&
      this.visualizer.receipt(id)?.revision === match.revision + 1;
    if (applied) match.revision++;
    if (!applied || saved?.id !== id || saved.coffee_bag_id !== target) {
      match.status = "unconfirmed";
      return false;
    }
    match.bag = bag;
    match.status = bag ? "linked" : "unassigned";
    if (editId && previous?.id !== bag?.id) match.undo = { editId, previous };
    if (manual && bag && bag.id !== uploaded.id) this.assigned?.(bag.id);
    return true;
  }

  history(shots: ShotListResponse, library: SimulatedBagLibrary) {
    return {
      ...shots,
      items: shots.items.map((shot) => {
        const match = shot.id && this.saved.get(shot.id);
        if (!match || !inScope(match, library)) return shot;
        this.refresh(match, library);
        const bag = match.intent?.bag ?? match.bag;
        if (!bag) return shot;
        return {
          ...shot,
          bagMatch: { status: match.status, name: bag.name, roastDate: bag.roastDate },
        };
      }),
    };
  }

  inspect() {
    return {
      events: this.events,
      requests: this.visualizer.requests,
      remote: this.visualizer.inspect(),
    };
  }
}
