import { readFileSync } from "node:fs";
import { chromium, expect } from "@playwright/test";

import {
  profileRecordListSchema,
  scaleSnapshotMessageSchema,
  workflowRecordSchema,
} from "../../src/rest/types";

const api = "http://127.0.0.1:8080/api/v1";
const entry = "http://127.0.0.1:3000/";
const scale = "ws://127.0.0.1:8080/ws/v1/scale/snapshot";

// Refuse direct execution outside the isolated launcher.
expect(process.cwd()).toBe("/app");
expect(
  readFileSync("/proc/net/dev", "utf8")
    .trim()
    .split("\n")
    .slice(2)
    .map((line) => line.split(":")[0].trim()),
).toEqual(["lo"]);

const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 1024, height: 600 },
    isMobile: true,
    hasTouch: true,
  });
  const { request } = page;
  await expect(
    await request.post(`${api}/settings`, { data: { simulatedDevices: ["machine", "scale"] } }),
  ).toBeOK();
  const scan = await request.post(`${api}/devices/scan?connect=true`);
  await expect(scan).toBeOK();
  const devices = await scan.json();
  console.log("Devices", devices);
  expect(devices).toHaveLength(2);
  for (const id of ["MockDe1", "MockScale"]) {
    expect(devices).toContainEqual(expect.objectContaining({ id, state: "connected" }));
  }

  const events: string[] = [];
  console.log("Chromium", browser.version());
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const socket = page
    .waitForEvent("websocket", (ws) => ws.url() === scale)
    .then((ws) => {
      ws.on("framereceived", ({ payload }) => {
        const frame = scaleSnapshotMessageSchema.parse(JSON.parse(payload.toString()));
        if ("status" in frame) events.push(String(frame.status));
        else if (typeof frame.weight === "number" && events.at(-1) !== "weight")
          events.push("weight");
      });
      return ws;
    });
  const workflow = page.waitForResponse(`${api}/workflow`);
  const start = await page.goto(entry);
  expect(start?.request().redirectedFrom()?.url()).toBe(entry);
  expect(new URL(page.url()).hostname).toBe("127.0.0.1");
  const current = await workflow;
  expect(current.status()).toBe(200);
  expect(await current.request().headerValue("origin")).toBe(new URL(page.url()).origin);
  const loaded = workflowRecordSchema.parse(await current.json()).profile?.title;
  expect(loaded).toBe("Default");
  console.log("Startup", page.url(), current.url(), current.status(), loaded);

  const stream = await socket;
  await expect.poll(() => events).toEqual(["connected", "weight"]);
  await expect(page.getByRole("button", { name: "Tare" })).toBeEnabled();
  await expect(
    await request.put(`${api}/devices/disconnect`, { data: { deviceId: "MockScale" } }),
  ).toBeOK();
  await expect
    .poll(() => events, { timeout: 15000 })
    .toEqual(["connected", "weight", "disconnected", "connected", "weight"]);
  expect(stream.isClosed()).toBe(false);
  await expect(page.getByText("0.0 g", { exact: true })).toBeVisible();
  console.log(stream.url(), events);
  await page.screenshot({ path: "proof/reconnected.png" });

  const profiles = page.waitForResponse(`${api}/profiles?includeHidden=true`);
  await page.getByRole("link", { name: "Profiles", exact: true }).click();
  const library = await profiles;
  expect(library.status()).toBe(200);
  const records = profileRecordListSchema.parse(await library.json());
  expect(records.some((record) => record.profile.title === "Londonium")).toBe(true);
  await page.getByTestId("library-row").getByText("Londonium", { exact: true }).click();
  await expect(page.getByRole("heading", { name: "Londonium", exact: true })).toBeVisible();
  await expect(page.getByTestId("loaded-profile-strip")).toContainText("Default");
  expect(errors).toEqual([]);
  console.log(library.url(), library.status(), records.length, "profiles, Londonium visible");
  await page.screenshot({ path: "proof/profiles.png" });
} finally {
  await browser.close();
}
