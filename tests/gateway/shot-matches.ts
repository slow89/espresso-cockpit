import { z } from "zod";
import { minimumPostShotSummarySeconds } from "../../src/lib/dashboard-post-shot-summary";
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
import { type Selection, ShotVisualizer } from "./shot-visualizer";

type Match = Selection & {
  status: "pending" | "linked" | "review" | "access" | "unconfirmed";
  visualizerId?: string;
};
const pair = z.object({
  type: z.enum(["shotUploaded", "shotBackSynced"]),
  shotId: z.string().min(1),
  visualizerId: z.uuid(),
});
const inScope = (match: Selection, library: SimulatedBagLibrary) =>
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
  private extraction?: {
    selection?: Selection;
    workflow: WorkflowRecord;
    measurements: ShotMeasurement[];
  };
  private matches = new Map<string, Match>();
  private events: z.infer<typeof pair>[] = [];
  private sequence = 0;

  start(library: SimulatedBagLibrary, workflow: WorkflowRecord) {
    let selection: Selection | undefined;
    if (library.status === "ready") {
      const bag = library.bags.find((candidate) => candidate.id === library.activeId);
      if (bag) selection = { machine: library.machine, account: library.account, bag };
    }
    this.extraction = structuredClone({ selection, workflow, measurements: [] });
  }

  record(machine: MachineSnapshot, scale: ScaleSnapshot | null) {
    if (machine.state.state === "espresso")
      this.extraction?.measurements.push(structuredClone({ machine, scale }));
  }

  save(state: GatewayScenarioState) {
    if (!this.extraction) return;
    const { selection, measurements, workflow } = this.extraction;
    this.extraction = undefined;
    const seconds = getShotDurationSeconds(measurements) ?? 0;
    if (seconds < minimumPostShotSummarySeconds) return;
    const id = "brew-" + ++this.sequence;
    const summary = { id, timestamp: measurements[0].machine.timestamp, workflow };
    state.shots.items.unshift(summary);
    state.shots.total++;
    state.shotDetails[id] = { ...summary, measurements };
    const settings = state.visualizerSettings;
    if (!isVisualizerEnabled(settings)) return;
    const frames = uploadMeasurements(measurements, settings.LengthThreshold ?? 5);
    if (!frames) return;
    if (selection) this.matches.set(id, { ...selection, status: "pending" });
    const event = this.visualizer.upload(id, workflow, frames, selection);
    this.events.push(event);
    return event;
  }

  receive(event: unknown, library: SimulatedBagLibrary) {
    const parsed = pair.safeParse(event);
    if (!parsed.success) return;
    const { shotId, visualizerId, type } = parsed.data;
    const match = this.matches.get(shotId);
    if (!match || !inScope(match, library) || match.status === "review") return;
    if (type === "shotBackSynced" && !match.visualizerId) return;
    const receipt = this.visualizer.receipt(visualizerId);
    if (receipt?.shotId !== shotId || (match.visualizerId && match.visualizerId !== visualizerId)) {
      match.status = "review";
      return;
    }
    match.visualizerId = visualizerId;
    const path = "/shots/" + visualizerId;
    const read = () => {
      const response = this.visualizer.request({ method: "GET", path });
      return response.status === 200 ? response.body : undefined;
    };
    const shot = read();
    if (shot?.id !== visualizerId) {
      match.status = "unconfirmed";
      return;
    }
    if (shot.coffee_bag_id === match.bag.id) {
      match.status = "linked";
      return;
    }
    if (
      (receipt.origin !== "empty" && receipt.origin !== "automatic") ||
      match.status === "linked" ||
      type === "shotBackSynced" ||
      library.status !== "ready" ||
      !library.bags.some((bag) => bag.id === match.bag.id)
    ) {
      match.status = "review";
      return;
    }
    if (match.status !== "pending") return;
    const result = this.visualizer.request({
      method: "PATCH",
      path,
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: { shot: { coffee_bag_id: match.bag.id } },
    });
    if (result.status === 401 || result.status === 403) {
      match.status = "access";
      return;
    }
    const saved = read();
    match.status =
      result.status === 200 &&
      result.body?.id === visualizerId &&
      result.body.coffee_bag_id === match.bag.id &&
      saved?.id === visualizerId &&
      saved.coffee_bag_id === match.bag.id
        ? "linked"
        : "unconfirmed";
  }

  history(shots: ShotListResponse, library: SimulatedBagLibrary) {
    return {
      ...shots,
      items: shots.items.map((shot) => {
        const match = shot.id && this.matches.get(shot.id);
        if (!match || !inScope(match, library)) return shot;
        return {
          ...shot,
          bagMatch: { status: match.status, name: match.bag.name, roastDate: match.bag.roastDate },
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
