import { expect, it, vi } from "vitest";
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

it("renews saved label URLs and rejects expired or out-of-scope reads", () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(10000);
  try {
    const bridge = new FakeBagBridge();
    const saved = bridge.saveBag(
      {
        machine: "counter",
        account: "owner",
        revision: 0,
        roaster: "Cedar Hill",
        coffee: { name: "Mistral", image: "data:image/jpeg;base64,/9j/2Q==" },
      },
      false,
    );
    if (saved.status !== "saved") throw new Error();
    function expires() {
      const library = bridge.read(false);
      if (library.status !== "ready") throw new Error();
      return library.bags.at(-1)!.imageExpires!;
    }
    const first = expires();
    const image = bridge.readImage(saved.bagId, first);
    expect(image).toBeDefined();
    clock.mockReturnValue(first);
    expect(bridge.readImage(saved.bagId, first)).toBeUndefined();
    const renewed = expires();
    expect(renewed).toBeGreaterThan(first);
    expect(bridge.readImage(saved.bagId, renewed)).toEqual(image);
    bridge.configure({ account: "guest" });
    expect(bridge.readImage(saved.bagId, renewed)).toBeUndefined();
  } finally {
    clock.mockRestore();
  }
});
