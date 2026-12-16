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
type Intent = {
  action: "assign" | "queued" | "undo" | "automatic";
  bag: PersonalBag | null;
  editId?: string;
};
type Attempt = Intent & { version: string; previous: PersonalBag | null };
type Reply = ReturnType<ShotVisualizer["request"]>;
type Match = Pick<Selection, "machine" | "account"> & {
  extractionId: string;
  shotId: string | null;
  visualizerId?: string;
  revision: number;
  version: string;
  status: ShotBagView["status"];
  bag: PersonalBag | null;
  intent?: Intent;
  attempt?: Attempt;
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
  offline = false;
  private delayed?: { extractionId: string; version: string; result: Reply };
  private extraction?: { match?: Match; workflow: WorkflowRecord; measurements: ShotMeasurement[] };
  private matches = new Map<string, Match>();
  private saved = new Map<string, Match>();
  private events: z.infer<typeof pair>[] = [];
  private sequence = 0;
  holdSave = false;
  private waiting: (() => void)[] = [];

  constructor(
    private readonly assigned?: (id: string) => void,
    readonly visualizer = new ShotVisualizer(),
    private readonly checkpoint?: () => void,
    records?: ReturnType<ShotMatches["records"]>,
  ) {
    if (!records) return;
    this.saved = records.saved;
    this.sequence = records.sequence;
    this.events = records.events;
    for (const match of this.saved.values()) this.matches.set(match.extractionId, match);
  }

  records() {
    return { saved: this.saved, sequence: this.sequence, events: this.events };
  }

  restart() {
    if (this.extraction || this.waiting.length) throw new Error("Restart requires a saved Shot");
    const next = new ShotMatches(
      this.assigned,
      this.visualizer,
      this.checkpoint,
      structuredClone(this.records()),
    );
    next.offline = this.offline;
    next.delayed = this.delayed;
    return next;
  }

  sync(library: SimulatedBagLibrary) {
    if (this.offline) return;
    for (const match of this.saved.values()) {
      if (!inScope(match, library) || match.status !== "syncing" || !match.visualizerId) continue;
      if (match.attempt) this.confirm(match, library, match.attempt.version);
      const intent = match.intent;
      if (intent && !match.attempt && match.status === "syncing")
        this.write(match, library, intent.bag, intent.action, intent.editId);
      this.checkpoint?.();
    }
  }

  replayResponse(library: SimulatedBagLibrary) {
    if (!this.delayed || this.offline) return;
    const { extractionId, version, result } = this.delayed;
    const match = this.matches.get(extractionId);
    if (match && inScope(match, library)) this.confirm(match, library, version, result);
  }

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
      if (!frames) return this.checkpoint?.();
      if (match) {
        match.shotId = id;
        this.saved.set(id, match);
      }
      const selection = match?.bag
        ? { machine: match.machine, account: match.account, bag: match.bag }
        : undefined;
      const event = this.visualizer.upload(id, workflow, frames, selection, match);
      this.events.push(event);
      this.checkpoint?.();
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
    if (this.offline || match.attempt || !match.visualizerId) return;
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
      const bag = match.intent ? match.intent.bag : match.bag;
      result.push({
        extractionId: match.extractionId,
        shotId: match.shotId,
        version: match.version,
        status: match.status,
        bagId: bag?.id ?? null,
        name: bag?.name ?? null,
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
      match.intent = { action: "queued", bag, editId: input.editId };
      match.version = randomUUID();
      return true;
    }
    if (match.status === "linked" && match.bag?.id === bag.id) return true;
    const unseen = match.intent?.action === "automatic" || match.intent?.action === "queued";
    return this.write(
      match,
      library,
      bag,
      unseen && !match.attempt ? "queued" : "assign",
      input.editId,
    );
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
      match.attempt = undefined;
      match.version = randomUUID();
      return;
    }
    if (match.status === "syncing") return;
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
    if (this.offline || match.attempt) {
      if (action === "sync" || (action === "automatic" && match.status !== "pending")) return false;
      match.intent = { bag, action, editId };
      match.version = randomUUID();
      match.status = "syncing";
      match.undo = undefined;
      return true;
    }
    const id = match.visualizerId!;
    const receipt = this.visualizer.receipt(id);
    if (!receipt || receipt.shotId !== match.shotId) return false;
    const path = "/shots/" + id;
    const shot = this.visualizer.request({ method: "GET", path }).body;
    const pending = match.status === "pending" || match.status === "syncing";
    const manual = action === "assign" || action === "undo" || action === "queued";
    const target = bag?.id ?? null;
    if (
      !manual &&
      !pending &&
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
    if (shot.coffee_bag_id === target || (!manual && !shot.coffee_bag_id && !target)) {
      match.bag = bag;
      match.status = bag ? "linked" : "unassigned";
      return true;
    }
    const uploaded = this.visualizer.uploadedBag;
    const previous =
      shot.coffee_bag_id === uploaded.id
        ? uploaded
        : (library.bags.find((b) => b.id === shot.coffee_bag_id) ?? null);
    if (
      action === "sync" ||
      (action !== "assign" &&
        action !== "undo" &&
        (!pending || (receipt.origin !== "empty" && receipt.origin !== "automatic"))) ||
      (bag && action !== "undo" && !library.bags.some((b) => b.id === target && !b.archived)) ||
      (manual && shot.coffee_bag_id && !previous)
    ) {
      match.status = "review";
      match.undo = undefined;
      if (manual) match.bag = previous;
      return false;
    }
    match.undo = undefined;
    match.attempt = { action, bag, editId, previous, version: match.version };
    match.intent = { action, bag, editId };
    match.status = "syncing";
    this.checkpoint?.();
    const result = this.visualizer.request(
      {
        method: "PATCH",
        path,
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: { shot: { coffee_bag_id: target } },
      },
      manual ? { revision: match.revision, bag } : undefined,
    );
    if (this.visualizer.mode === "loseResponse") {
      this.visualizer.mode = "normal";
      this.delayed = { extractionId: match.extractionId, version: match.version, result };
      return true;
    }
    match.intent = undefined;
    return this.confirm(match, library, match.version, result);
  }

  private confirm(match: Match, library: Library, version: string, result?: Reply) {
    const attempt = match.attempt;
    if (!attempt || attempt.version !== version || (result && match.version !== version))
      return false;
    match.attempt = undefined;
    if (result?.status === 401 || result?.status === 403) {
      match.status = "access";
      return false;
    }
    const id = match.visualizerId!;
    const { bag, previous, editId, action } = attempt;
    const target = bag?.id ?? null;
    const saved = this.visualizer.request({ method: "GET", path: "/shots/" + id }).body;
    const receipt = this.visualizer.receipt(id);
    const applied =
      (!result ||
        (result.status === 200 &&
          result.body?.id === id &&
          result.body.coffee_bag_id === target)) &&
      receipt?.shotId === match.shotId &&
      receipt?.revision === match.revision + 1;
    if (applied) match.revision++;
    if (!applied || saved?.id !== id || saved.coffee_bag_id !== target) {
      match.status = "unconfirmed";
      this.refresh(match, library);
      return false;
    }
    match.bag = bag;
    if (version !== match.version) return false;
    match.intent = undefined;
    match.status = bag ? "linked" : "unassigned";
    if (editId && previous?.id !== bag?.id) match.undo = { editId, previous };
    if (action !== "automatic" && bag && bag.id !== this.visualizer.uploadedBag.id)
      this.assigned?.(bag.id);
    return true;
  }

  history(shots: ShotListResponse, library: SimulatedBagLibrary) {
    return {
      ...shots,
      items: shots.items.map((shot) => {
        const match = shot.id && this.saved.get(shot.id);
        if (!match || !inScope(match, library)) return shot;
        this.refresh(match, library);
        const bag = match.intent ? match.intent.bag : match.bag;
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
