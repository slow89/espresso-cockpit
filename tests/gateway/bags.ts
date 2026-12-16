import { coffeeDetails, type BagLibrary, type Activation } from "../../src/lib/bags";
import { manualBagSchema } from "../../src/lib/manual-bag";
import { PersonalLibrary } from "./manual-bags";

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
  variety: "Bourbon",
  country: "Colombia",
  processing: "Washed",
  tasting_notes: "Peach, jasmine",
  notes: "Honey and stone fruit",
  image: "fixture.jpg",
  metadata: { lot: index },
}));

type RecordIds = { activeId: string | null; recentIds: string[] };

export type SimulatedBagLibrary = ReturnType<FakeBagBridge["read"]>;

export class FakeBagBridge {
  private records = new Map<string, RecordIds>();
  private revision = 0;
  private machine = "counter";
  private account = "owner";
  private status: BagLibrary["status"] = "ready";
  private shots: (string | null)[] = [];

  recordsForRestart() {
    return {
      machine: this.machine,
      account: this.account,
      status: this.status,
      records: this.records,
      libraries: this.libraries,
      revision: this.revision,
      choiceVersion: this.choiceVersion,
      shots: this.shots,
    };
  }

  constructor(saved?: ReturnType<FakeBagBridge["recordsForRestart"]>) {
    if (!saved) return;
    Object.assign(this, saved);
    for (const [account, library] of this.libraries)
      this.libraries.set(account, Object.assign(new PersonalLibrary([]), library));
  }

  private get scope() {
    return JSON.stringify([this.machine, this.account]);
  }

  private get selection(): RecordIds {
    return this.records.get(this.scope) ?? { activeId: null, recentIds: [] };
  }

  private libraries = new Map([["owner", new PersonalLibrary(personalBags)]]);
  private choiceVersion = 0;

  get library() {
    let library = this.libraries.get(this.account);
    if (!library) {
      library = new PersonalLibrary([]);
      this.libraries.set(this.account, library);
    }
    return library;
  }

  private get visualizer() {
    return this.library.bags;
  }

  saveBag(raw: unknown, extracting: boolean) {
    const draft = manualBagSchema.safeParse(raw);
    if (!draft.success) return { status: "unsupported" } as const;
    const input = draft.data;
    if (
      this.status !== "ready" ||
      extracting ||
      input.machine !== this.machine ||
      input.account !== this.account ||
      input.revision !== this.revision
    ) {
      return { status: "unavailable" } as const;
    }
    return this.library.create(input, this.choiceVersion);
  }

  readBag(id: string, extracting: boolean) {
    const bag = this.visualizer.find((record) => record.id === id);
    if (this.status !== "ready" || !bag) return null;
    return {
      id: bag.id,
      roaster_id: bag.roaster_id,
      choiceVersion: this.choiceVersion,
      machine: this.machine,
      account: this.account,
      revision: this.revision,
      activeId: this.selection.activeId,
      extracting,
    };
  }

  configure({
    machine = this.machine,
    account = this.account,
    status = this.status,
    recentIds,
    archivedIds,
  }: {
    machine?: string;
    account?: string;
    status?: BagLibrary["status"];
    recentIds?: string[];
    archivedIds?: string[];
  }) {
    this.machine = machine;
    this.account = account;
    this.status = status;
    if (archivedIds) {
      for (const bag of this.visualizer) bag.archived = archivedIds.includes(bag.id);
    }
    if (recentIds) {
      this.choiceVersion++;
      this.records.set(this.scope, { activeId: recentIds[0] ?? null, recentIds });
    }
    this.revision++;
  }

  private get imageExpires() {
    return (Math.floor((Date.now() + 5000) / 30000) + 1) * 30000;
  }

  readImage(id: string, expires: number) {
    if (this.status !== "ready" || expires <= Date.now() || expires > this.imageExpires) return;
    const image = this.visualizer.find((bag) => bag.id === id)?.image;
    if (image?.startsWith("data:image/jpeg;base64,"))
      return Buffer.from(image.split(",")[1], "base64");
  }

  read(extracting: boolean) {
    if (this.status !== "ready") return { status: this.status };
    return {
      status: "ready",
      machine: this.machine,
      account: this.account,
      revision: this.revision,
      extracting,
      ...this.selection,
      customFields: this.library.fields,
      bags: this.visualizer.map(({ id, name, roaster, roast_date, image, archived, ...rest }) => ({
        archived,
        details: coffeeDetails.parse(rest),
        imageExpires: image?.startsWith("data:") ? this.imageExpires : undefined,
        id,
        name,
        roaster,
        roastDate: roast_date,
        roastLevel: rest.roast_level,
      })),
    } satisfies BagLibrary;
  }

  activate(input: Activation, extracting: boolean) {
    if (
      extracting ||
      this.status !== "ready" ||
      input.revision !== this.revision ||
      input.account !== this.account ||
      input.machine !== this.machine ||
      !this.visualizer.some((bag) => bag.id === input.bagId && !bag.archived)
    )
      return false;
    this.records.set(this.scope, {
      activeId: input.bagId,
      recentIds: [...new Set([input.bagId, ...this.selection.recentIds])].slice(0, 4),
    });
    this.choiceVersion++;
    this.revision++;
    return true;
  }

  recordAssignment(bagId: string) {
    const { activeId, recentIds } = this.selection;
    this.records.set(this.scope, {
      activeId,
      recentIds: [...new Set([bagId, ...recentIds])].slice(0, 4),
    });
  }

  startShot() {
    this.shots.push(this.status === "ready" ? this.selection.activeId : null);
    this.revision++;
  }

  inspect() {
    return { selection: this.selection, shots: this.shots, visualizer: this.visualizer };
  }
}
