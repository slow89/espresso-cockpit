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
  function brew(seconds = 6) {
    matches.start(bridge.read(false), state.workflow);
    const machine = {
      ...state.machineSnapshot,
      state: { state: "espresso", substate: "pouring" },
    } as const;
    for (const elapsed of [0, seconds]) {
      matches.record(
        { ...machine, timestamp: new Date(1_800_000_000_000 + elapsed * 1000).toISOString() },
        null,
      );
    }
    return matches.save(state);
  }
  return { state, bridge, first, second, select, matches, brew };
}

it("binds identical timestamps to the saved IDs and accepts reversed upload events once", () => {
  const { state, bridge, first, second, select, matches, brew } = setup();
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
      roast_level: "Medium",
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

it("leaves a manual edit made before a delayed upload event intact", () => {
  const { bridge, first, second, select, matches, brew, state } = setup();
  select(first.id);
  const event = brew()!;
  matches.visualizer.edit(event.visualizerId, second.id);
  matches.receive(event, bridge.read(false));
  expect(matches.inspect().remote[0].coffee_bag_id).toBe(second.id);
  expect(matches.inspect().requests.map((request) => request.method)).toEqual(["GET"]);
  expect(matches.history(state.shots, bridge.read(false)).items[0].bagMatch).toMatchObject({
    status: "review",
  });
});

it("keeps a later manual change, even when an old upload event is replayed", () => {
  const { bridge, first, second, select, matches, brew, state } = setup();
  select(first.id);
  const event = brew()!;
  matches.receive(event, bridge.read(false));
  matches.visualizer.edit(event.visualizerId, second.id);
  matches.receive({ ...event, type: "shotBackSynced" }, bridge.read(false));
  matches.receive(event, bridge.read(false));
  expect(matches.inspect().remote[0].coffee_bag_id).toBe(second.id);
  expect(matches.inspect().requests.filter((r) => r.method === "PATCH")).toHaveLength(1);
  expect(matches.history(state.shots, bridge.read(false)).items[0].bagMatch).toMatchObject({
    status: "review",
  });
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
    select(first.id);
    const event = brew(5)!;
    matches.receive(event, bridge.read(false));
    expect(matches.history(state.shots, bridge.read(false)).items[0].bagMatch).toMatchObject({
      status,
    });
    expect(matches.inspect().requests.filter((r) => r.method === "PATCH")).toHaveLength(writes);
    if (mode === "automatic") {
      expect(matches.inspect().remote[0].coffee_bag_id).toEqual(first.id);
      expect(matches.visualizer.undated.roast_date).toBeNull();
    }
  },
);
