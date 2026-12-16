import { afterEach, describe, expect, it, vi } from "vitest";
import { createBridgeClient } from "./client";

const client = createBridgeClient("http://bridge.test");
const shot = {
  id: "shot/1",
  timestamp: "2026-01-01T10:00:00Z",
  workflow: { context: { grinderSetting: "2.3", coffeeName: "Test" } },
  measurements: [],
};
const updated = { ...shot, workflow: { context: { grinderSetting: "2.1", coffeeName: "Test" } } };

describe("Bridge grind correction", () => {
  afterEach(() => vi.restoreAllMocks());

  it("writes only the changed field to the selected Shot and reads that ID back", async () => {
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json(shot))
      .mockResolvedValueOnce(Response.json(updated))
      .mockResolvedValueOnce(Response.json(updated));
    await expect(client.correctShotGrind(shot, "2.1")).resolves.toEqual(updated);
    expect(fetch.mock.calls.map(([url, init]) => [url, init?.method ?? "GET"])).toEqual([
      ["http://bridge.test/api/v1/shots/shot%2F1", "GET"],
      ["http://bridge.test/api/v1/shots/shot%2F1", "PUT"],
      ["http://bridge.test/api/v1/shots/shot%2F1", "GET"],
    ]);
    expect(JSON.parse(String(fetch.mock.calls[1][1]?.body))).toEqual({
      workflow: { context: { grinderSetting: "2.1" } },
    });
  });

  it.each([{ ...shot, id: "wrong" }, { ...shot, timestamp: "2026-01-01T10:00:10Z" }, updated])(
    "refuses a changed target before writing",
    async (different) => {
      const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json(different));
      await expect(client.correctShotGrind(shot, "2.1")).rejects.toThrow();
      expect(fetch).toHaveBeenCalledTimes(1);
    },
  );

  it.each([shot, { ...updated, id: "wrong" }])("does not trust an echoed update", async (stale) => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json(shot))
      .mockResolvedValueOnce(Response.json(updated))
      .mockResolvedValueOnce(Response.json(stale));
    await expect(client.correctShotGrind(shot, "2.1")).rejects.toThrow();
  });
});
