import { expect, it } from "vitest";
import { FakeBagBridge } from "./bags";

it("rejects competing changes, including a delayed switch after the shot has ended", () => {
  const bridge = new FakeBagBridge();
  const { visualizer } = bridge.inspect();
  const initial = { ...bridge.read(false), bagId: visualizer[0].id };
  if (initial.status !== "ready") throw new Error();
  expect(bridge.activate(initial, false)).toBe(true);
  expect(bridge.activate({ ...initial, bagId: visualizer[1].id }, false)).toBe(false);
  const delayed = { ...bridge.read(false), bagId: visualizer[1].id };
  if (delayed.status !== "ready") throw new Error();
  bridge.startShot();
  expect(bridge.activate(delayed, false)).toBe(false);
  expect(bridge.inspect().shots).toEqual([visualizer[0].id]);
  expect(bridge.inspect().selection.activeId).toEqual(visualizer[0].id);
});
