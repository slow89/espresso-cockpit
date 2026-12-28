import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, type TestContext } from "vitest";
import type { ShotBagView } from "../../src/lib/shot-bags";
import { ShotVisualizer } from "./shot-visualizer";
import { FakeBagBridge } from "./bags";
import type { ShotMatches } from "./shot-matches";

const settings = "/api/v1/plugins/visualizer.reaplugin/settings";

async function fixture({ expect, onTestFinished }: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), "cockpit-shot-"));
  let child: ChildProcess | undefined;
  let origin: string;
  async function start(paused = false) {
    const args = [
      "--import",
      "tsx",
      "tests/gateway/server.ts",
      "--port",
      "0",
      "--shot-fixture",
      dir,
    ];
    if (paused) args.push("--pause-sync");
    const bridge = spawn(process.execPath, args, { stdio: ["ignore", "pipe", "inherit"] });
    child = bridge;
    const line = await Promise.race([
      once(bridge.stdout, "data").then(([data]) => String(data)),
      once(bridge, "exit").then(() => {
        throw new Error("Bridge exited before listening");
      }),
    ]);
    origin = line.match(/http:\/\/127\.0\.0\.1:\d+/)![0];
  }
  async function stop() {
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const exited = once(child, "exit");
    child.kill("SIGKILL");
    expect(await exited).toEqual([null, "SIGKILL"]);
  }
  async function request(path: string, body?: unknown, method = body ? "POST" : "GET") {
    const response = await fetch(origin + path, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    expect(response.ok, path).toBe(true);
    return response.json();
  }
  const inspect = (body?: unknown): Promise<ReturnType<ShotMatches["inspect"]>> =>
    request("/__control/shot-matches", body);
  const views = (): Promise<ShotBagView[]> => request("/__control/shot-bags");
  async function assign(bagId: string) {
    const [view] = await views();
    const editId = randomUUID();
    expect(
      await request("/__control/shot-bags", { ...view, action: "assign", bagId, editId }),
    ).toEqual({ accepted: true });
    return editId;
  }
  async function brew() {
    const start = await request("/api/v1/machine/state/espresso", undefined, "PUT");
    expect(start.state.state).toBe("espresso");
    await expect
      .poll(
        async () =>
          Date.parse((await request("/api/v1/machine/state")).timestamp) -
          Date.parse(start.timestamp),
        { timeout: 12000, interval: 250 },
      )
      .toBeGreaterThanOrEqual(6500);
    expect((await request("/api/v1/machine/state/idle", undefined, "PUT")).state.state).toBe(
      "idle",
    );
  }

  onTestFinished(async () => {
    await stop();
    await rm(dir, { recursive: true, force: true });
  });
  return { dir, start, stop, request, inspect, views, assign, brew };
}

it.concurrent.for(["confirmed", "newer choice", "manual conflict", "same bag edit", "clear"])(
  "reconciles a lost PATCH after killing the fake Bridge: %s",
  { timeout: 35000 },
  async (outcome, context) => {
    const { expect } = context;
    const { dir, start, stop, request, inspect, views, assign, brew } = await fixture(context);
    await start(true);
    const {
      bags: [first, second, third],
    } = await request("/__control/bags");
    await brew();
    const [event] = (await inspect()).events;
    expect(event.shotId).toBe("brew-1");
    const clear = outcome === "clear";
    const latest = outcome === "newer choice";
    const manualBag =
      outcome === "manual conflict" ? third.id : outcome === "same bag edit" ? first.id : undefined;
    const committed = clear ? null : first.id;
    await inspect({ event });
    if (!clear) await inspect({ mode: "loseResponse" });
    let editId = await assign(first.id);
    if (clear) {
      await inspect({ mode: "loseResponse" });
      expect(
        await request("/__control/shot-bags", { ...(await views())[0], action: "undo", editId }),
      ).toEqual({ accepted: true });
    }
    if (latest || manualBag) editId = await assign(second.id);
    const [pending] = await views();
    expect(pending).toMatchObject({
      status: "syncing",
      bagId: latest || manualBag ? second.id : committed,
    });
    const before = await inspect();
    const path = "/shots/" + event.visualizerId;
    const initial = clear ? ["GET", "PATCH", "GET", "GET", "PATCH"] : ["GET", "PATCH"];
    expect(before.requests.map((r) => [r.method, r.path])).toEqual(
      initial.map((method) => [method, path]),
    );
    expect(before.remote).toMatchObject([{ id: event.visualizerId, coffee_bag_id: committed }]);
    await stop();
    const remote = new ShotVisualizer(dir);
    expect(remote.inspect()).toMatchObject([{ id: event.visualizerId, coffee_bag_id: committed }]);
    expect(remote.requests).toEqual(before.requests);
    if (manualBag) remote.edit(event.visualizerId, manualBag, new FakeBagBridge().read(false));
    await start();
    await expect
      .poll(() => new ShotVisualizer(dir).requests.length, { timeout: 5000 })
      .toBeGreaterThan(initial.length);
    expect((await request("/api/v1/shots/" + event.shotId)).extractionId).toBe(
      pending.extractionId,
    );
    const bagId = manualBag ?? (latest ? second.id : committed);
    const status = manualBag ? "review" : clear ? "unassigned" : "linked";
    await expect
      .poll(views)
      .toMatchObject([{ extractionId: pending.extractionId, shotId: event.shotId, status, bagId }]);
    const after = await inspect();
    expect(after.events).toEqual([event]);
    expect(after.remote).toMatchObject([{ id: event.visualizerId, coffee_bag_id: bagId }]);
    expect(after.requests.slice(0, initial.length)).toEqual(before.requests);
    expect(after.requests.slice(initial.length).map((r) => [r.method, r.path])).toEqual(
      (latest ? ["GET", "GET", "PATCH", "GET"] : ["GET"]).map((method) => [method, path]),
    );
    expect(
      after.requests.flatMap((r) => (r.method === "PATCH" ? [r.body.shot.coffee_bag_id] : [])),
    ).toEqual(latest ? [first.id, second.id] : clear ? [first.id, null] : [first.id]);
    expect((await views())[0].undoId).toBe(status === "linked" ? editId : undefined);
    if (outcome === "manual conflict") {
      await brew();
      expect((await inspect()).events.map((e) => e.shotId)).toEqual(["brew-1", "brew-2"]);
      expect((await views())[0].status).toBe("review");
      expect((await inspect()).requests).toEqual(after.requests);
    }
  },
);

it.concurrent(
  "keeps a correction pending across restart until its exact upload arrives",
  { timeout: 35000 },
  async (context) => {
    const { expect } = context;
    const { dir, start, stop, request, inspect, views, assign, brew } = await fixture(context);
    await start();
    const bags = "/__control/bags";
    const [original, corrected, current] = (await request(bags)).bags;
    await request("/__control/bag-records", { recentIds: [original.id] });
    await brew();
    const [event] = (await inspect()).events;
    const editId = await assign(corrected.id);
    const shot = { shotId: event.shotId, bagId: corrected.id };
    expect(await views()).toMatchObject([{ ...shot, status: "pending" }]);
    expect(await request(bags, { ...(await request(bags)), bagId: current.id })).toEqual({
      accepted: true,
    });
    await stop();
    await start();

    const backSync = { ...event, type: "shotBackSynced" };
    await inspect({ event: { ...event, shotId: "unrelated" } });
    await inspect({ event: { type: event.type, shotId: event.shotId } });
    await inspect({ event: { type: backSync.type, visualizerId: event.visualizerId } });
    await inspect({ event: backSync });
    await brew();
    expect((await views())[0]).toMatchObject({ ...shot, status: "pending" });
    const waiting = await inspect();
    expect(waiting.events.map((e) => e.shotId)).toEqual([event.shotId, "brew-2"]);
    expect(waiting.requests).toEqual([]);
    expect((await request(bags)).activeId).toBe(current.id);

    expect((await inspect({ offline: true, event })).requests).toEqual([]);
    expect((await views())[0]).toMatchObject({ ...shot, status: "syncing" });
    await inspect({ offline: false });
    const path = "/shots/" + event.visualizerId;
    const get = { method: "GET", path };
    const patch = { method: "PATCH", path, body: { shot: { coffee_bag_id: corrected.id } } };
    await expect
      .poll(() => new ShotVisualizer(dir).requests, { timeout: 5000 })
      .toMatchObject([get, patch, get]);
    const linked = { ...shot, status: "linked", undoId: editId };
    expect((await views())[0]).toMatchObject(linked);
    await inspect({ event });
    const replay = await inspect({ event: backSync });
    expect(replay.requests).toMatchObject([get, patch, get, get, get]);
    expect(replay.remote[0]).toMatchObject({ id: event.visualizerId, coffee_bag_id: corrected.id });
    expect((await views())[0]).toMatchObject(linked);
    expect((await request(bags)).activeId).toBe(current.id);
  },
);

it.concurrent.for([
  { block: { AutoUpload: false }, enable: { AutoUpload: true } },
  { block: { Username: "" }, enable: { Username: "test-user" } },
  { block: { Password: "" }, enable: { Password: "test-only" } },
])(
  "keeps a correction queued and new brews local across restart with $block",
  { timeout: 35000 },
  async ({ block, enable }, context) => {
    const { expect } = context;
    const { start, stop, request, inspect, views, assign, brew } = await fixture(context);
    await start(true);
    await brew();
    const [event] = (await inspect()).events;
    const bagId = (await request("/__control/bags")).bags[1].id;
    await inspect({ event, offline: true });
    const editId = await assign(bagId);
    const before = await inspect({ offline: false });
    expect(before.requests).toEqual([]);
    expect(await request(settings, block)).toMatchObject(block);
    await stop();
    await start();
    expect(await request(settings)).toMatchObject(block);
    await brew();
    expect((await request("/api/v1/shots/brew-2")).id).toBe("brew-2");
    expect(await views()).toMatchObject([{ shotId: event.shotId, status: "syncing", bagId }]);
    expect(await inspect()).toEqual(before);

    await request(settings, enable);
    await expect
      .poll(views, { timeout: 5000 })
      .toMatchObject([{ status: "linked", bagId, undoId: editId }]);
    const after = await inspect();
    expect(after.events).toEqual([event]);
    expect(after.remote).toMatchObject([{ id: event.visualizerId, coffee_bag_id: bagId }]);
    expect(after.requests.map((r) => [r.method, r.path])).toEqual(
      ["GET", "PATCH", "GET"].map((method) => [method, "/shots/" + event.visualizerId]),
    );
  },
);

it.concurrent(
  "keeps brews below the saved upload minimum local after restart",
  { timeout: 35000 },
  async (context) => {
    const { expect } = context;
    const { start, stop, request, brew, inspect, views } = await fixture(context);
    await start();
    await request(settings, { LengthThreshold: 30 });
    await stop();
    await start();
    expect(await request(settings)).toMatchObject({ AutoUpload: true, LengthThreshold: 30 });
    await brew();
    expect((await request("/api/v1/shots/brew-1")).id).toBe("brew-1");
    expect(await views()).toEqual([]);
    expect(await inspect()).toEqual({ events: [], requests: [], remote: [] });

    await request(settings, { LengthThreshold: 0 });
    await stop();
    await start();
    expect((await request(settings)).LengthThreshold).toBe(0);
    await brew();
    expect((await inspect()).events.map((event) => event.shotId)).toEqual(["brew-2"]);
  },
);
