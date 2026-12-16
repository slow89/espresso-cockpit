import { expect, it } from "vitest";
import { manualBagSchema, mergeBagMetadata } from "../../src/lib/manual-bag";
import { FakeBagBridge } from "./bags";

const input = {
  machine: "counter",
  account: "owner",
  revision: 0,
  roaster: "Solstice",
  coffee: { name: "Orchard", variety: "Bourbon", notes: "Try finer", tasting_notes: "Apple" },
};

it("requires names, an optional valid date and known native keys", () => {
  expect(manualBagSchema.safeParse({ ...input, roaster: " " }).success).toBe(false);
  for (const coffee of [
    { name: " " },
    { name: "A", roast_date: "2026-02-29" },
    { name: "A", unknown: "x" },
  ]) {
    expect(manualBagSchema.safeParse({ ...input, coffee }).success).toBe(false);
  }
});

it("preserves unrelated metadata on a partial change and blocks unconfigured fields", () => {
  expect(mergeBagMetadata({ lot: "12", score: 92 }, { lot: "14" }, ["lot", "score"])).toEqual({
    lot: "14",
    score: 92,
  });
  const bridge = new FakeBagBridge();
  const before = bridge.inspect();
  expect(
    bridge.saveBag({ ...input, coffee: { ...input.coffee, metadata: { secret: "x" } } }, false),
  ).toEqual({ status: "unsupported" });
  expect(bridge.inspect()).toEqual(before);
});

it("keeps an existing roast intact and reuses its personal roaster for another date", () => {
  const bridge = new FakeBagBridge();
  const first = bridge.inspect().visualizer[0];
  const draft = {
    ...input,
    roaster: "cedar  HILL",
    coffee: { name: "Los Naranjos", roast_date: first.roast_date!, notes: "Changed" },
  };
  expect(bridge.saveBag(draft, false)).toEqual({ status: "duplicate" });
  expect(bridge.inspect().visualizer[0].notes).toBe("Honey and stone fruit");
  const saved = bridge.saveBag(
    { ...draft, coffee: { ...draft.coffee, roast_date: "2026-11-15" } },
    false,
  );
  expect(saved).toMatchObject({ status: "saved", roasterId: first.roaster_id });
  expect(bridge.inspect().selection.activeId).toBeNull();
});

it("refuses a stale scope, a stale revision, or a save during extraction", () => {
  const bridge = new FakeBagBridge();
  for (const change of [{ machine: "remote" }, { account: "other" }, { revision: 4 }]) {
    expect(bridge.saveBag({ ...input, ...change }, false).status).toBe("unavailable");
  }
  expect(bridge.saveBag(input, true).status).toBe("unavailable");
  expect(bridge.inspect().visualizer).toHaveLength(6);
});

it("keeps an archived personal roast unique and rejects a direct activation", () => {
  const bridge = new FakeBagBridge();
  const bag = bridge.inspect().visualizer[0];
  bridge.configure({ archivedIds: [bag.id] });
  const library = bridge.read(false);
  if (library.status !== "ready") throw new Error();
  const before = structuredClone(bridge.inspect());
  expect(bridge.activate({ ...library, bagId: bag.id }, false)).toBe(false);
  expect(
    bridge.saveBag(
      {
        ...input,
        revision: library.revision,
        roaster: bag.roaster,
        coffee: { name: " Los   NARANJOS ", roast_date: bag.roast_date },
      },
      false,
    ),
  ).toEqual({ status: "duplicate" });
  expect(bridge.inspect()).toEqual(before);
});
