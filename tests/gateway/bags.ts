import type { BagLibrary, Activation } from "../../src/lib/bags";

const personalBags = [
  ["Los Naranjos", "Cedar Hill", "2026-11-14"],
  ["Kayon Mountain", "Waypoint", "2026-11-10"],
  ["La Primavera", "Cedar Hill", "2026-11-04"],
  ["Kiambu", "North Pier", "2026-10-23"],
  ["Night Shift", "North Pier", "2026-10-19"],
  ["La Primavera", "Cedar Hill", "2026-10-08"],
].map(([name, roaster, roast_date], index) => ({
  id: `00000000-0000-4000-8000-00000000000${index}`,
  name,
  roaster,
  roast_date,
  notes: "Honey and stone fruit",
  image: "fixture.jpg",
  metadata: { lot: index },
}));

type RecordIds = { activeId: string | null; recentIds: string[] };

export class FakeBagBridge {
  private records = new Map<string, RecordIds>();
  private revision = 0;
  private machine = "counter";
  private account = "owner";
  private status: BagLibrary["status"] = "ready";
  private shots: (string | null)[] = [];

  private get scope() {
    return JSON.stringify([this.machine, this.account]);
  }

  private get selection(): RecordIds {
    return this.records.get(this.scope) ?? { activeId: null, recentIds: [] };
  }

  private get visualizer() {
    return this.account === "owner" ? personalBags : [];
  }

  configure({
    machine = this.machine,
    account = this.account,
    status = this.status,
    recentIds,
  }: {
    machine?: string;
    account?: string;
    status?: BagLibrary["status"];
    recentIds?: string[];
  }) {
    this.machine = machine;
    this.account = account;
    this.status = status;
    if (recentIds) this.records.set(this.scope, { activeId: recentIds[0] ?? null, recentIds });
    this.revision++;
  }

  read(extracting: boolean): BagLibrary {
    if (this.status !== "ready") return { status: this.status };
    return {
      status: "ready",
      machine: this.machine,
      account: this.account,
      revision: this.revision,
      extracting,
      ...this.selection,
      bags: this.visualizer.map(({ id, name, roaster, roast_date }) => ({
        id,
        name,
        roaster,
        roastDate: roast_date,
      })),
    };
  }

  activate(input: Activation, extracting: boolean) {
    if (
      extracting ||
      this.status !== "ready" ||
      input.revision !== this.revision ||
      input.account !== this.account ||
      input.machine !== this.machine ||
      !this.visualizer.some((bag) => bag.id === input.bagId)
    )
      return false;
    this.records.set(this.scope, {
      activeId: input.bagId,
      recentIds: [...new Set([input.bagId, ...this.selection.recentIds])].slice(0, 4),
    });
    this.revision++;
    return true;
  }

  startShot() {
    this.shots.push(this.status === "ready" ? this.selection.activeId : null);
    this.revision++;
  }

  inspect() {
    return { selection: this.selection, shots: this.shots, visualizer: this.visualizer };
  }
}
