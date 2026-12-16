import { expect, it } from "vitest";
import { FakeBagBridge } from "./bags";
import { gatewayScenarios } from "./scenarios";
import { ShotMatches } from "./shot-matches";

function setup() {
  const state = structuredClone(gatewayScenarios["dashboard-idle"].state);
  const bridge = new FakeBagBridge();
  const [first, second] = bridge.inspect().visualizer;
  const matches = new ShotMatches();
  const select = (...recentIds: string[]) => bridge.configure({ recentIds });
  const brew = (seconds = 6) =>
    brewFrames([
      [0, "pouring"],
      [seconds, "pouring"],
    ]);
  function brewFrames(frames: [number, string][]) {
    matches.start(bridge.read(false), state.workflow);
    for (const [elapsed, substate] of frames) {
      matches.record(
        {
          ...state.machineSnapshot,
          state: { state: "espresso", substate },
          timestamp: new Date(1_800_000_000_000 + elapsed * 1000).toISOString(),
        },
        null,
      );
    }
    return matches.save(state);
  }
  return { state, bridge, first, second, select, matches, brew, brewFrames };
}

it("binds identical timestamps to the saved IDs and accepts reversed upload events once", () => {
  const { state, bridge, first, second, select, matches, brew } = setup();
  first.roast_level = "Dark";
  select(first.id);
  const a = brew()!;
  select(second.id);
  const b = brew()!;
  const frozen = structuredClone(state.shotDetails);
  expect(a.shotId).not.toBe(b.shotId);
  expect(state.shotDetails[a.shotId].timestamp).toEqual(state.shotDetails[b.shotId].timestamp);
  const library = bridge.read(false);
  matches.receive({ type: a.type, shotId: a.shotId }, library);
  matches.receive({ type: b.type, visualizerId: b.visualizerId }, library);
  expect(matches.inspect().requests).toEqual([]);
  const before = structuredClone(matches.inspect().remote);
  matches.receive(b, library);
  matches.receive(a, library);
  matches.receive(a, library);
  matches.receive({ ...a, type: "shotBackSynced" }, library);
  const { requests, remote } = matches.inspect();
  expect(requests.map((r) => [r.method, r.path])).toEqual([
    ["GET", "/shots/" + b.visualizerId],
    ["PATCH", "/shots/" + b.visualizerId],
    ["GET", "/shots/" + b.visualizerId],
    ["GET", "/shots/" + a.visualizerId],
    ["PATCH", "/shots/" + a.visualizerId],
    ["GET", "/shots/" + a.visualizerId],
    ["GET", "/shots/" + a.visualizerId],
    ["GET", "/shots/" + a.visualizerId],
  ]);
  expect(requests.filter((r) => r.method === "PATCH").map((r) => [r.headers, r.body])).toEqual(
    [second, first].map((bag) => [
      { Accept: "application/json", "Content-Type": "application/json" },
      { shot: { coffee_bag_id: bag.id } },
    ]),
  );
  expect(remote).toEqual(
    [first, second].map((bag, i) => ({
      ...before[i],
      coffee_bag_id: bag.id,
      bean_brand: bag.roaster,
      bean_type: bag.name,
      roast_date: bag.roast_date,
      roast_level: bag.roast_level,
      canonical_coffee_bag_id: "20000000-0000-4000-8000-00000000000" + i,
    })),
  );
  expect(state.shotDetails).toEqual(frozen);
});

it("leaves unselected uploads alone and respects the meaningful extraction and plugin thresholds", () => {
  const { state, bridge, first, select, matches, brew } = setup();
  const unselected = brew()!;
  select(first.id);
  matches.receive(unselected, bridge.read(false));
  expect(brew(4.99)).toBeUndefined();
  state.visualizerSettings.AutoUpload = false;
  expect(brew()).toBeUndefined();
  state.visualizerSettings.AutoUpload = true;
  state.visualizerSettings.LengthThreshold = 8;
  expect(brew()).toBeUndefined();
  expect(matches.inspect().remote).toHaveLength(1);
  expect(matches.inspect().requests).toHaveLength(0);
  expect(matches.history(state.shots, bridge.read(false))).toEqual(state.shots);
});

it("saves the whole shot locally but only uploads the first uninterrupted extraction", () => {
  const { state, first, select, matches, brewFrames, bridge } = setup();
  select(first.id);
  const before = state.shots.total;
  expect(
    brewFrames([
      [0, "preparingForShot"],
      [1.018, "preinfusion"],
      [5.523, "pouring"],
    ]),
  ).toBeUndefined();
  expect(state.shots.total).toBe(before + 1);
  const local = state.shots.items[0];
  expect(state.shotDetails[local.id!].measurements).toHaveLength(3);
  expect(matches.history(state.shots, bridge.read(false)).items[0]).toEqual(local);
  expect(
    brewFrames([
      [0, "preinfusion"],
      [4.999, "pouring"],
      [5, "ending"],
      [6, "pouring"],
      [12, "pouring"],
    ]),
  ).toBeUndefined();
  state.visualizerSettings.LengthThreshold = 0;
  expect(
    brewFrames([
      [0, "preparingForShot"],
      [6, "ending"],
    ]),
  ).toBeUndefined();
  expect(matches.inspect()).toEqual({ events: [], remote: [], requests: [] });
  state.visualizerSettings.LengthThreshold = 5;
  const event = brewFrames([
    [0, "preparingForShot"],
    [1, "preinfusion"],
    [6, "pouring"],
    [8, "ending"],
  ])!;
  expect(matches.inspect().events).toEqual([event]);
  expect(matches.inspect().remote[0].telemetry.map((m) => m.machine.state.substate)).toEqual([
    "preinfusion",
    "pouring",
  ]);
  expect(state.shotDetails[event.shotId].measurements).toHaveLength(4);
});

it("rejects a crossed pair, an unknown account and a conflicted remapping", () => {
  const { state, bridge, first, select, matches, brew } = setup();
  select(first.id);
  const a = brew()!;
  const b = brew()!;
  matches.receive({ ...a, visualizerId: b.visualizerId }, bridge.read(false));
  matches.receive(a, bridge.read(false));
  bridge.configure({ account: "guest" });
  matches.receive(b, bridge.read(false));
  expect(matches.history(state.shots, bridge.read(false))).toEqual(state.shots);
  expect(matches.inspect().requests).toEqual([]);
});

it.each(["before", "after"])(
  "keeps a manual edit to a never-brewed bag %s first delivery through replay and back-sync",
  (timing) => {
    const { bridge, first, second, select, matches, brew, state } = setup();
    select(first.id);
    const event = brew()!;
    if (timing === "after") matches.receive(event, bridge.read(false));
    second.roast_level = "Light";
    const library = bridge.read(false);
    expect(matches.inspect().events).toEqual([event]);
    matches.visualizer.edit(event.visualizerId, second.id, library);
    const edited = structuredClone(matches.inspect().remote);
    expect(edited).toMatchObject([
      {
        coffee_bag_id: second.id,
        bean_brand: second.roaster,
        bean_type: second.name,
        roast_date: second.roast_date,
        roast_level: "Light",
        canonical_coffee_bag_id: expect.any(String),
      },
    ]);
    const before = timing === "after" ? ["GET", "PATCH", "GET"] : [];
    const methods = () => matches.inspect().requests.map((r) => r.method);
    expect(methods()).toEqual(before);
    const sync = { ...event, type: "shotBackSynced" };
    for (const delivery of timing === "after" ? [sync, event] : [event, sync, event]) {
      matches.receive(delivery, library);
      expect(matches.inspect().remote).toEqual(edited);
      expect(methods()).toEqual([...before, "GET"]);
    }
    expect(matches.history(state.shots, library).items[0].bagMatch).toMatchObject({
      status: "review",
    });
  },
);

it("rejects unknown and other accounts' bags without blocking the original link", () => {
  const { bridge, first, select, matches, brew } = setup();
  select(first.id);
  const event = brew()!;
  const owner = bridge.read(false);
  const before = structuredClone(matches.inspect());
  matches.visualizer.edit(event.visualizerId, matches.visualizer.undated.id, owner);
  expect(matches.inspect()).toEqual(before);
  bridge.configure({ account: "guest" });
  const saved = bridge.saveBag(
    { ...bridge.read(false), roaster: "Waypoint", coffee: { name: "Guest bag" } },
    false,
  );
  if (saved.status !== "saved") throw new Error();
  matches.visualizer.edit(event.visualizerId, saved.bagId, bridge.read(false));
  expect(matches.inspect()).toEqual(before);
  matches.receive(event, owner);
  expect(matches.inspect().remote[0].coffee_bag_id).toBe(first.id);
});

it.each([
  ["correct", "linked", 0],
  ["automatic", "linked", 1],
  ["unknown", "review", 0],
  ["denied", "access", 1],
  ["ignored", "unconfirmed", 1],
  ["staleRead", "unconfirmed", 1],
] as const)(
  "handles %s without guessing provenance or claiming a failed link",
  (mode, status, writes) => {
    const { bridge, first, select, matches, brew, state } = setup();
    matches.visualizer.mode = mode;
    first.roast_level = "Light";
    select(first.id);
    const event = brew(5)!;
    matches.receive(event, bridge.read(false));
    expect(matches.history(state.shots, bridge.read(false)).items[0].bagMatch).toMatchObject({
      status,
    });
    expect(matches.inspect().requests.filter((r) => r.method === "PATCH")).toHaveLength(writes);
    if (status === "linked")
      expect(matches.inspect().remote[0]).toMatchObject({ roast_level: "Light" });
    if (mode === "automatic") {
      expect(matches.inspect().remote[0].coffee_bag_id).toEqual(first.id);
      expect(matches.visualizer.undated.roast_date).toBeNull();
    }
  },
);
function corrections() {
  const env = setup();
  const { bridge, matches } = env;
  const current = () => matches.views(bridge.read(false))[0];
  const assign = (bagId: string, view = current()) =>
    matches.change(
      { ...view, action: "assign", bagId, editId: crypto.randomUUID() },
      bridge.read(false),
    );
  const undo = (view = current()) =>
    matches.change({ ...view, action: "undo", editId: view.undoId! }, bridge.read(false));
  return { ...env, assign, undo, current };
}

it("applies a held intent to its extraction even when a second shot saves and uploads first", () => {
  const { bridge, matches, select, first, second, brew, assign, current, undo } = corrections();
  select(first.id);
  matches.holdSave = true;
  brew();
  const before = current();
  expect(before.shotId).toBeNull();
  expect(assign(second.id)).toBe(true);
  expect(assign(first.id, before)).toBe(false);
  matches.holdSave = false;
  const later = brew()!;
  matches.receive(later, bridge.read(false));
  matches.release();
  const event = matches.inspect().events[1];
  expect(current().shotId).toBe(event.shotId);
  expect(current().bagId).toBe(second.id);
  for (const delivery of [event, event, { ...event, type: "shotBackSynced" }])
    matches.receive(delivery, bridge.read(false));
  expect(matches.inspect().remote.map((s) => s.coffee_bag_id)).toEqual([first.id, second.id]);
  expect(undo()).toBe(true);
  matches.receive(event, bridge.read(false));
  expect(matches.inspect().remote.map((s) => s.coffee_bag_id)).toEqual([first.id, null]);
  expect(
    matches
      .inspect()
      .requests.filter((r) => r.method === "PATCH")
      .map((r) => r.body.shot),
  ).toEqual([{ coffee_bag_id: first.id }, { coffee_bag_id: second.id }, { coffee_bag_id: null }]);
});

it("supersedes a simulated automatic bag before upload and restores that exact native link", () => {
  const { matches, bridge, first, second, select, assign, undo, brew } = corrections();
  select(first.id);
  matches.visualizer.mode = "automatic";
  const event = brew()!;
  const original = structuredClone(matches.inspect().remote);
  expect(assign(second.id)).toBe(true);
  matches.receive(event, bridge.read(false));
  expect(matches.inspect().remote[0].coffee_bag_id).toBe(second.id);
  expect(undo()).toBe(true);
  matches.receive(event, bridge.read(false));
  expect(matches.inspect().remote).toEqual(original);
});

it("rejects stale assignments and Undo even when the same bag returns before readback", () => {
  const { bridge, matches, select, first, second, brew, assign, current, undo } = corrections();
  select(first.id);
  const event = brew()!;
  matches.receive(event, bridge.read(false));
  const initial = current();
  expect(assign(second.id)).toBe(true);
  const edited = current();
  expect(assign(first.id, initial)).toBe(false);
  matches.visualizer.edit(event.visualizerId, first.id, bridge.read(false));
  matches.visualizer.edit(event.visualizerId, second.id, bridge.read(false));
  expect(undo(edited)).toBe(false);
  expect(current().undoId).toBeUndefined();
  expect(matches.inspect().remote[0].coffee_bag_id).toBe(second.id);
  expect(assign(first.id)).toBe(true);
  expect(undo(edited)).toBe(false);
  expect(matches.inspect().remote[0].coffee_bag_id).toBe(first.id);
});

it("keeps a newer Visualizer assignment when a queued correction arrives", () => {
  const { bridge, matches, select, first, second, brew, assign, current } = corrections();
  select(first.id);
  const event = brew()!;
  expect(assign(second.id)).toBe(true);
  matches.visualizer.edit(event.visualizerId, first.id, bridge.read(false));
  matches.receive(event, bridge.read(false));
  expect(current()).toMatchObject({ status: "review", bagId: first.id });
  expect(matches.inspect().requests.map((r) => r.method)).toEqual(["GET"]);
});

it("keeps Undo unresolved if the readback omits the cleared field", () => {
  const { bridge, matches, first, brew, assign, current, undo } = corrections();
  const event = brew()!;
  matches.receive(event, bridge.read(false));
  expect(assign(first.id)).toBe(true);
  matches.visualizer.mode = "missingClearRead";
  expect(undo()).toBe(false);
  expect(current().status).toBe("unconfirmed");
  expect(current().undoId).toBeUndefined();
});

it.each(["ignored", "staleRead", "denied"] as const)(
  "keeps a failed %s clear unresolved after replay",
  (mode) => {
    const { bridge, matches, first, brew, assign, current, undo } = corrections();
    const event = brew()!;
    matches.receive(event, bridge.read(false));
    expect(assign(first.id)).toBe(true);
    matches.visualizer.mode = mode;
    expect(undo()).toBe(false);
    matches.receive(event, bridge.read(false));
    expect(current().status).toBe(mode === "denied" ? "access" : "unconfirmed");
    expect(current().undoId).toBeUndefined();
    expect(matches.inspect().remote[0].coffee_bag_id).toBe(first.id);
  },
);

it("recovers only the latest correction and reads back a lost success before any retry", () => {
  const { bridge, matches, select, first, second, brew, assign, current } = corrections();
  select(first.id);
  const event = brew()!;
  const library = bridge.read(false);
  matches.offline = true;
  matches.receive(event, library);
  const stale = current();
  expect(assign(first.id)).toBe(true);
  expect(assign(second.id)).toBe(true);
  expect(assign(first.id, stale)).toBe(false);
  const intent = current();
  expect(intent).toMatchObject({ status: "syncing", bagId: second.id });
  expect(matches.inspect().requests).toEqual([]);
  const owner = matches.restart();
  expect(owner.views(library)).toEqual([intent]);
  owner.visualizer.mode = "loseResponse";
  owner.offline = false;
  owner.sync(library);
  expect(owner.inspect().requests.map((r) => r.method)).toEqual(["GET", "PATCH"]);
  expect(owner.views(library)[0].status).toBe("syncing");
  const recovered = owner.restart();
  recovered.sync(library);
  recovered.sync(library);
  recovered.replayResponse(library);
  expect(recovered.views(library)[0]).toMatchObject({ status: "linked", bagId: second.id });
  expect(recovered.inspect().remote).toMatchObject([
    { id: event.visualizerId, coffee_bag_id: second.id },
  ]);
  expect(recovered.inspect().requests.map((r) => [r.method, r.path])).toEqual(
    ["GET", "PATCH", "GET"].map((method) => [method, "/shots/" + event.visualizerId]),
  );
});

it("keeps an offline Undo to unassigned across restart, including an explicit null readback", () => {
  const { bridge, matches, first, brew, assign, undo, current } = corrections();
  const event = brew()!;
  const library = bridge.read(false);
  matches.receive(event, library);
  expect(assign(first.id)).toBe(true);
  matches.offline = true;
  expect(undo()).toBe(true);
  expect(current()).toMatchObject({ status: "syncing", bagId: null, name: null });
  const owner = matches.restart();
  owner.offline = false;
  owner.sync(library);
  expect(owner.views(library)[0]).toMatchObject({ status: "unassigned", bagId: null });
  expect(owner.inspect().remote[0].coffee_bag_id).toBeNull();
});

it("preserves an intervening manual edit on reconnect and back-sync", () => {
  const { bridge, matches, first, second, select, brew, assign } = corrections();
  select(first.id);
  const event = brew()!;
  const library = bridge.read(false);
  matches.receive(event, library);
  matches.offline = true;
  expect(assign(second.id)).toBe(true);
  matches.visualizer.edit(event.visualizerId, first.id, library);
  const owner = matches.restart();
  owner.offline = false;
  owner.sync(library);
  owner.receive({ ...event, type: "shotBackSynced" }, library);
  expect(owner.views(library)[0]).toMatchObject({ status: "review", bagId: first.id });
  expect(owner.inspect().requests.filter((r) => r.method === "PATCH")).toHaveLength(1);
});

it("ignores the old success when the phone replaces a still unconfirmed assignment", () => {
  const { bridge, matches, first, second, brew, assign, current } = corrections();
  const library = bridge.read(false);
  matches.receive(brew()!, library);
  matches.visualizer.mode = "loseResponse";
  expect(assign(first.id)).toBe(true);
  expect(assign(second.id)).toBe(true);
  const latest = current();
  matches.replayResponse(library);
  expect(current()).toEqual(latest);
  matches.sync(library);
  matches.replayResponse(library);
  expect(current()).toMatchObject({ status: "linked", bagId: second.id });
  expect(
    matches
      .inspect()
      .requests.filter((r) => r.method === "PATCH")
      .map((r) => r.body?.shot.coffee_bag_id),
  ).toEqual([first.id, second.id]);
});

it("waits for a late ID, ignores the wrong account and never overwrites uncertain origin", () => {
  const { bridge, matches, first, second, select, brew, assign } = corrections();
  select(first.id);
  matches.visualizer.mode = "unknown";
  const event = brew()!;
  const library = bridge.read(false);
  matches.offline = true;
  matches.receive({ type: event.type, shotId: event.shotId }, library);
  expect(assign(second.id)).toBe(true);
  const owner = matches.restart();
  owner.sync(library);
  expect(owner.views(library)[0].status).toBe("pending");
  owner.receive(event, library);
  owner.offline = false;
  bridge.configure({ account: "guest" });
  owner.sync(bridge.read(false));
  expect(owner.inspect().requests).toEqual([]);
  owner.sync(library);
  expect(owner.views(library)[0].status).toBe("review");
  expect(owner.inspect().requests.map((r) => r.method)).toEqual(["GET"]);
});
