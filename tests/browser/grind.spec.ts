import type { Page, WebSocketRoute } from "@playwright/test";
import { brew } from "./brew-simulator";
import { assertNoAppErrors, assertNoCriticalOverflow, expect, test } from "./fixtures";

const bridge = "http://127.0.0.1:18080";

test.beforeEach(async ({ context }, info) => {
  test.skip(
    Boolean(process.env.PLAYWRIGHT_REAL_GATEWAY_URL) || info.project.name !== "tablet-7-landscape",
  );
  context.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/v1/shots")) {
      expect(["GET", "OPTIONS"]).toContain(request.method());
    }
  });
});

for (const screen of ["tablet", "phone"]) {
  test.describe(screen, () => {
    const viewport =
      screen === "phone" ? { width: 390, height: 844 } : { width: 1024, height: 600 };
    test.use({ viewport, hasTouch: true, isMobile: true });

    test("saves only the Brew grind and leaves earlier shots unchanged", async ({
      app,
      browserSignals,
      page,
      request,
    }, info) => {
      test.setTimeout(60_000);
      await app.gotoScenario({ route: "/?dev=true", scenarioId: "dashboard-grind" });
      const field = page.getByLabel("Grind setting", { exact: true });
      const summary = page.getByTestId("dashboard-tablet-post-shot-summary");
      const get = async (path: string) => (await request.get(bridge + path)).json();
      const readShot = (id: string) => get("/api/v1/shots/" + id);
      async function pull(value: string) {
        await brew(page, request, 6500, false);
        await expect(summary.getByText("Saved · " + value)).toBeVisible();
        await expect(summary.getByRole("button", { name: "Correct grind" })).toHaveCount(0);
        const latest = await get("/api/v1/shots/latest");
        const shot = await readShot(latest.id);
        expect(shot).toMatchObject(latest);
        expect(shot.measurements.length).toBeGreaterThan(0);
        await summary.getByRole("button", { name: "Done" }).tap();
        return shot;
      }
      async function enter(value: string) {
        await field.fill(value);
        await field.press("Enter");
        await expect
          .poll(async () => (await app.readWorkflow()).context?.grinderSetting ?? "")
          .toBe(value);
        await expect(field).toBeEnabled();
      }
      await expect(field).toBeEnabled();
      await expect(field).toHaveValue("");
      await assertNoCriticalOverflow(page);
      const original = await app.readWorkflow();
      const bags = await get("/__control/bags");
      await enter("2.3");
      expect(await get("/__control/bags")).toEqual(bags);
      const first = await pull("2.3");
      expect(first.workflow).toEqual({
        ...original,
        context: { ...original.context, grinderSetting: "2.3" },
      });
      await expect(field).toHaveValue("2.3");
      await page.evaluate(() => {
        Object.defineProperty(AbortSignal, "timeout", { value: undefined, configurable: true });
      });
      await page.getByRole("button", { name: "Increase grind" }).tap();
      await expect(field).toHaveValue("2.4");
      await page.reload();
      await expect(field).toHaveValue("2.4");
      await expect(field).toBeInViewport({ ratio: 1 });
      await info.attach("reloaded", { body: await page.screenshot(), contentType: "image/png" });
      const second = await pull("2.4");
      expect(second.workflow.context.grinderSetting).toBe("2.4");
      await page.getByRole("button", { name: "Decrease grind" }).tap();
      await expect(field).toHaveValue("2.3");
      await enter("");
      const blank = await pull("Unknown");
      expect(blank.workflow.context.grinderSetting ?? null).toBeNull();
      await expect(field).toHaveValue("");
      expect(await readShot(first.id)).toEqual(first);
      expect(await readShot(second.id)).toEqual(second);
      expect(await get("/__control/bags")).toEqual({ ...bags, revision: bags.revision + 3 });
      const history = await get("/api/v1/shots");
      expect(history.total).toBe(3);
      expect(history.items).toMatchObject([{ id: blank.id }, { id: second.id }, { id: first.id }]);
      const { events, remote } = await get("/__control/shot-matches");
      expect(events.map((event: { shotId: string }) => event.shotId)).toEqual([
        first.id,
        second.id,
        blank.id,
      ]);
      expect(remote).toMatchObject([
        { id: events[0].visualizerId, grinder_setting: "2.3" },
        { id: events[1].visualizerId, grinder_setting: "2.4" },
        { id: events[2].visualizerId },
      ]);
      expect(remote[2]).not.toHaveProperty("grinder_setting");
      await info.attach("persisted-records", {
        body: JSON.stringify({ first, second, blank, events, remote }),
        contentType: "application/json",
      });
      await assertNoCriticalOverflow(page);
      assertNoAppErrors(browserSignals);
    });
  });
}

async function observeRecap(page: Page) {
  let timestamp = "";
  let shotState: WebSocketRoute | undefined;
  const reads: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.startsWith("/api/v1/shots/")) reads.push(r.url());
  });
  await page.routeWebSocket("**/ws/v1/machine/shotState", (socket) => {
    shotState = socket;
  });
  await page.routeWebSocket("**/ws/v1/machine/snapshot", (socket) => {
    socket.connectToServer().onMessage((message) => {
      const sample = JSON.parse(String(message));
      delete sample.extractionId;
      if (sample.state.substate === "pouring") timestamp = sample.timestamp;
      socket.send(JSON.stringify(sample));
    });
  });
  function identify(shotId: string | null) {
    expect(timestamp).toBeTruthy();
    const frame = {
      event: "state",
      state: "pouring",
      timestamp,
      scaleConnected: true,
      scaleLost: false,
      machineHasAutonomousSAW: false,
      shotId,
    };
    shotState!.send(JSON.stringify(frame));
  }
  return { reads, identify };
}

const shotPath = "/api/v1/shots/brew-1";
const pendingShot = { allowedStatusPaths: [shotPath], allowedConsoleSources: [shotPath] };

test("@recap shows the Workflow saved at finish in recap and History after a mid-shot change", async ({
  app,
  browserSignals,
  page,
  context,
  request,
}, info) => {
  await page.clock.install();
  const { reads, identify } = await observeRecap(page);
  await app.gotoScenario({ route: "/?dev=true", scenarioId: "dashboard-grind" });
  const field = page.getByLabel("Grind setting", { exact: true });
  await expect(field).toBeInViewport({ ratio: 1, timeout: 20_000 });
  await field.fill("2.3");
  await field.press("Enter");
  await expect.poll(async () => (await app.readWorkflow()).context?.grinderSetting).toBe("2.3");
  await expect(field).toBeEnabled();
  await page.screenshot({ path: info.outputPath("start-setting.png") });
  const control = bridge + "/__control/shot-matches";
  await request.post(control, { data: { holdSave: true } });
  const original = await app.readWorkflow();
  const peer = await context.newPage();
  await peer.goto(page.url());
  await expect(peer.getByLabel("Grind setting")).toHaveValue("2.3");
  const started = page.getByTestId("dashboard-tablet-shot-workspace");
  await peer.route("**/api/v1/workflow", async (route) => {
    if (route.request().method() === "PUT") await started.waitFor();
    await route.continue();
  });
  const pending = peer.waitForRequest(
    (r) => r.url().endsWith("/api/v1/workflow") && r.method() === "PUT",
  );
  await peer.getByRole("button", { name: "Increase grind" }).tap();
  expect((await pending).postDataJSON()).toEqual({ context: { grinderSetting: "2.4" } });
  await page.bringToFront();
  const pulling = brew(page, request, 6500, false);
  await expect.poll(async () => (await app.readWorkflow()).context?.grinderSetting).toBe("2.4");
  await expect(started).toBeVisible();
  await pulling;
  const summary = page.getByTestId("dashboard-tablet-post-shot-summary");
  await expect(summary.getByRole("button", { name: "Saving" })).toBeVisible();
  await expect(summary.getByText("Unavailable")).toBeVisible();
  expect((await request.get(bridge + shotPath)).status()).toBe(404);
  const expected = { ...original, context: { ...original.context, grinderSetting: "2.4" } };
  expect(await app.readWorkflow()).toEqual(expected);
  await peer.unroute("**/api/v1/workflow");
  await peer.getByRole("button", { name: "Done" }).tap();
  await peer.getByRole("button", { name: "Increase grind" }).tap();
  await expect.poll(async () => (await app.readWorkflow()).context?.grinderSetting).toBe("2.5");
  await page.clock.pauseAt(new Date(Date.now() + 1000));
  const missing = () =>
    page.waitForResponse((r) => r.url() === bridge + shotPath && r.status() === 404);
  const first = missing();
  identify("brew-1");
  await (await first).finished();
  const second = missing();
  const saveDelayMs = 2_287;
  await page.clock.fastForward(1_000);
  await (await second).finished();
  await page.clock.fastForward(saveDelayMs - 1_000);
  await expect(summary.getByText("Unavailable")).toBeVisible();
  await request.post(control, { data: { holdSave: false } });
  await page.clock.resume();
  await expect(summary.getByText("Saved · 2.4")).toBeVisible();
  expect(reads.length).toBeGreaterThan(2);
  const count = reads.length;
  await page.clock.fastForward(30_000);
  expect(reads).toHaveLength(count);
  expect(new Set(reads)).toEqual(new Set([bridge + shotPath]));
  const shot = await (await request.get(bridge + shotPath)).json();
  expect(shot.id).toBe("brew-1");
  expect(shot.workflow).toEqual(expected);
  await page.screenshot({ path: info.outputPath("recap.png") });
  await summary.getByRole("link", { name: "Shots" }).tap();
  await expect(page).toHaveURL(new RegExp("shotId=" + shot.id));
  await expect(page.getByText("Lagom 01 / 2.4", { exact: true })).toBeVisible();
  await page.reload();
  const grinder = page.getByText("Lagom 01 / 2.4", { exact: true });
  await grinder.scrollIntoViewIfNeeded();
  await expect(grinder).toBeInViewport();
  await expect(page.getByLabel("espresso telemetry monitor")).toBeVisible();
  await page.screenshot({ path: info.outputPath("history.png") });
  await info.attach("mid-brew", {
    body: JSON.stringify({ original, atFinish: expected, current: await app.readWorkflow(), shot }),
    contentType: "application/json",
  });
  await assertNoCriticalOverflow(page);
  await peer.close();
  assertNoAppErrors(browserSignals, pendingShot);
});

test("shows only the phone's saved grind despite a tablet draft and steps from fresh Workflow", async ({
  app,
  browser,
  browserSignals,
  page,
  request,
}, info) => {
  await app.gotoScenario({ route: "/?dev=true", scenarioId: "dashboard-idle" });
  const tablet = page.getByLabel("Grind setting");
  await expect(tablet).toHaveValue("5.2");
  const original = await app.readWorkflow();
  const phone = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const writes: unknown[] = [];
  const historyWrites: string[] = [];
  for (const device of [page, phone]) {
    device.on("request", (r) => {
      if (r.method() === "PUT" && r.url().endsWith("/api/v1/workflow"))
        writes.push(r.postDataJSON());
      if (
        new URL(r.url()).pathname.startsWith("/api/v1/shots") &&
        !["GET", "OPTIONS"].includes(r.method())
      )
        historyWrites.push(r.method() + " " + r.url());
    });
  }
  try {
    await phone.goto(page.url());
    const input = phone.getByLabel("Grind setting");
    await expect(input).toHaveValue("5.2");
    async function enter(value: string) {
      await input.tap();
      await input.clear();
      await input.fill(value);
      await input.press("Enter");
      await expect.poll(async () => (await app.readWorkflow()).context?.grinderSetting).toBe(value);
      await expect(input).toBeEnabled();
    }
    await tablet.fill("8.7");
    await enter("7.0");
    await expect(tablet).toHaveValue("8.7");
    expect(writes).toEqual([{ context: { grinderSetting: "7.0" } }]);
    await info.attach("tablet-draft", { body: await page.screenshot(), contentType: "image/png" });
    await brew(phone, request, 6500, false);
    for (const device of [page, phone]) {
      const facts = device.getByTestId("dashboard-tablet-post-shot-summary");
      await expect(facts.getByText("Saved · 7.0", { exact: true })).toBeVisible();
      await expect(facts.getByText(/On screen|Start grind/iu)).toHaveCount(0);
    }
    expect(writes).toEqual([{ context: { grinderSetting: "7.0" } }]);
    expect(historyWrites).toEqual([]);
    const summary = page.getByTestId("dashboard-tablet-post-shot-summary");
    await info.attach("saved-grind", {
      body: await page.screenshot(),
      contentType: "image/png",
    });
    await summary.getByRole("button", { name: "Done" }).tap();
    await expect(tablet).toHaveValue("7.0");
    await phone.getByRole("button", { name: "Done" }).tap();
    await enter("6.0");
    await info.attach("phone-saved", { body: await phone.screenshot(), contentType: "image/png" });
    await expect(tablet).toHaveValue("7.0");
    await page.getByRole("button", { name: "Increase grind" }).tap();
    await expect(tablet).toHaveValue("6.1");
    await info.attach("tablet-stepped", {
      body: await page.screenshot(),
      contentType: "image/png",
    });
    await enter("6.0");
    await page.getByRole("button", { name: "Decrease grind" }).tap();
    await expect(tablet).toHaveValue("5.9");
    expect(await app.readWorkflow()).toEqual({
      ...original,
      context: { ...original.context, grinderSetting: "5.9" },
    });
    expect(writes).toEqual(
      ["7.0", "6.0", "6.1", "6.0", "5.9"].map((grinderSetting) => ({
        context: { grinderSetting },
      })),
    );
    expect(historyWrites).toEqual([]);
    assertNoAppErrors(browserSignals);
  } finally {
    await phone.close();
  }
});

test("does not step from the cached grind if the Workflow read fails", async ({
  app,
  page,
  browserSignals,
}, info) => {
  await app.gotoScenario({ route: "/?dev=true", scenarioId: "dashboard-idle" });
  const input = page.getByLabel("Grind setting");
  await expect(input).toHaveValue("5.2");
  const original = await app.readWorkflow();
  const path = "/api/v1/workflow";
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith(path) && r.method() === "PUT") writes.push(r.postData() ?? "");
  });
  await app.failNext({ path, method: "GET", status: 503, body: { error: "Unavailable" } });
  const increase = page.getByRole("button", { name: "Increase grind" });
  await increase.tap();
  await expect(page.getByText("Can't read grind. Nothing saved.")).toBeVisible();
  await info.attach("read-failed", { body: await page.screenshot(), contentType: "image/png" });
  expect(writes).toEqual([]);
  expect(await app.readWorkflow()).toEqual(original);
  await increase.tap();
  await expect(input).toHaveValue("5.3");
  await expect(page.getByText("Can't read grind. Nothing saved.")).toHaveCount(0);
  expect(writes).toHaveLength(1);
  expect(browserSignals.networkErrors).toEqual([
    { method: "GET", url: bridge + path, status: 503 },
  ]);
  assertNoAppErrors(browserSignals, { allowedStatusPaths: [path], allowedConsoleSources: [path] });
});

test("waits for a late read and steps a typed draft once", async ({
  app,
  page,
  browserSignals,
}) => {
  await app.gotoScenario({ route: "/?dev=true", scenarioId: "dashboard-idle" });
  const input = page.getByLabel("Grind setting");
  await expect(input).toHaveValue("5.2");
  const writes: unknown[] = [];
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/v1/workflow", async (route) => {
    if (route.request().method() === "GET") await waiting;
    if (route.request().method() === "PUT") writes.push(route.request().postDataJSON());
    await route.continue();
  });
  await input.tap();
  await input.fill("7.2");
  await page.getByRole("button", { name: "Increase grind" }).tap();
  try {
    await expect(input).toBeDisabled();
    await expect(input).toHaveValue("7.2");
    expect(writes).toEqual([]);
  } finally {
    release();
  }
  await expect(input).toHaveValue("7.3");
  expect(writes).toEqual([{ context: { grinderSetting: "7.3" } }]);
  expect((await app.readWorkflow()).context?.grinderSetting).toBe("7.3");
  assertNoAppErrors(browserSignals);
});

for (const status of [503, 200]) {
  test(`reports an unverified Workflow write when Bridge returns ${status} without the requested value`, async ({
    app,
    browserSignals,
    page,
  }, info) => {
    await app.gotoScenario({ scenarioId: "dashboard-idle" });
    const field = page.getByLabel("Grind setting");
    await expect(field).toHaveValue("5.2");
    const original = await app.readWorkflow();
    const path = "/api/v1/workflow";
    await app.failNext({
      method: "PUT",
      path,
      status,
      body: status === 200 ? original : { error: "Unavailable" },
    });
    await page.getByRole("button", { name: "Increase grind" }).tap();
    await expect(page.getByText("Grind unverified")).toBeInViewport();
    await expect(field).toHaveValue("5.2");
    expect(await app.readWorkflow()).toEqual(original);
    await info.attach("unverified-" + status, {
      body: await page.screenshot(),
      contentType: "image/png",
    });
    await page.reload();
    await expect(field).toHaveValue("5.2");
    expect(browserSignals.networkErrors).toEqual(
      status === 503 ? [{ method: "PUT", url: bridge + path, status }] : [],
    );
    assertNoAppErrors(browserSignals, {
      allowedStatusPaths: [path],
      allowedConsoleSources: [path],
    });
  });
}

test("does not show the current Workflow or another extraction as saved grind", async ({
  app,
  page,
  request,
  browserSignals,
}, info) => {
  await app.gotoScenario({ route: "/?dev=true", scenarioId: "dashboard-grind" });
  const field = page.getByLabel("Grind setting");
  await field.fill("2.3");
  await field.press("Enter");
  await expect.poll(async () => (await app.readWorkflow()).context?.grinderSetting).toBe("2.3");
  await page.route("**/api/v1/shots/brew-*", async (route) => {
    const response = await route.fetch();
    const shot = await response.json();
    shot.workflow.context.grinderSetting = "9.9";
    await route.fulfill({ response, json: { ...shot, extractionId: "other-extraction" } });
  });
  const detail = page.waitForResponse(/\/shots\/brew-/);
  await brew(page, request, 6500, false);
  expect((await (await detail).json()).extractionId).toBe("other-extraction");
  const summary = page.getByTestId("dashboard-tablet-post-shot-summary");
  await expect(summary.getByText("Unavailable")).toBeVisible();
  await expect(summary.getByText(/Saved ·/)).toHaveCount(0);
  await info.attach("mismatch", { body: await page.screenshot(), contentType: "image/png" });
  assertNoAppErrors(browserSignals);
});

for (const hasId of [true, false]) {
  test(`@recap uses only a matching shotState ID in recap (${hasId ? "delayed" : "missing"})`, async ({
    app,
    page,
    request,
    browserSignals,
  }, info) => {
    const { reads, identify } = await observeRecap(page);
    await app.gotoScenario({ route: "/?dev=true", scenarioId: "dashboard-grind" });
    const field = page.getByLabel("Grind setting");
    await field.fill("3.7");
    await field.press("Enter");
    await expect.poll(async () => (await app.readWorkflow()).context?.grinderSetting).toBe("3.7");
    await page.reload();
    await expect(field).toHaveValue("3.7");
    await brew(page, request, 6500, false);
    const summary = page.getByTestId("dashboard-tablet-post-shot-summary");
    await expect(summary.getByLabel("espresso telemetry monitor")).toBeVisible();
    await expect(summary.getByText("Unavailable")).toBeVisible();
    identify(hasId ? "brew-1" : null);
    if (hasId) {
      await expect(summary.getByText("Saved · 3.7")).toBeVisible();
      expect(reads).toEqual([bridge + "/api/v1/shots/brew-1"]);
      await info.attach("delayed-recap", {
        body: await page.screenshot(),
        contentType: "image/png",
      });
      await summary.getByRole("link", { name: "Shots" }).tap();
      await expect(page).toHaveURL(/shotId=brew-1/);
    } else {
      await expect(summary.getByText("Unavailable")).toBeVisible();
      await expect(summary.getByRole("link", { name: "Shots" })).toHaveCount(0);
      expect(reads).toEqual([]);
      await info.attach("missing-recap", {
        body: await page.screenshot(),
        contentType: "image/png",
      });
      await summary.getByRole("button", { name: "Done" }).tap();
      await page.getByRole("link", { name: "Shots", exact: true }).tap();
      await expect(page).toHaveURL(/\/history$/);
    }
    await expect(page.getByText("Lagom 01 / 3.7", { exact: true })).toBeVisible();
    await expect(page.getByLabel("espresso telemetry monitor")).toBeVisible();
    assertNoAppErrors(browserSignals);
  });
}

for (const action of ["Done", "Profiles", "new shot", "permanent absence", "wrong ID"]) {
  test(`@recap stops reading the identified shot on ${action}`, async ({
    app,
    browserSignals,
    page,
    request,
  }, info) => {
    await page.clock.install();
    const { reads, identify } = await observeRecap(page);
    await app.gotoScenario({ route: "/?dev=true", scenarioId: "dashboard-grind" });
    const summary = page.getByTestId("dashboard-tablet-post-shot-summary");
    await expect(page.getByLabel("Grind setting")).toBeEnabled();
    await brew(page, request, 6500, false);
    const path = "/api/v1/shots/not-published";
    const url = bridge + path;
    const pending = page.waitForRequest(url);
    if (action === "new shot") {
      await page.route(url, () => {});
    }
    if (action === "wrong ID") {
      await page.route(url, async (route) => {
        const other = await request.get(bridge + shotPath);
        await route.fulfill({ response: other });
      });
    }
    identify("not-published");
    const read = await pending;
    if (action === "new shot") {
      const aborted = page.waitForEvent("requestfailed", (r) => r === read);
      await page.getByRole("button", { name: "Start shot simulator" }).tap();
      await expect(page.getByTestId("dashboard-tablet-shot-workspace")).toBeVisible();
      expect((await aborted).failure()?.errorText).toContain("ABORTED");
    } else {
      expect((await read.response())?.status()).toBe(action === "wrong ID" ? 200 : 404);
      if (action === "Done") await summary.getByRole("button", { name: "Done" }).tap();
      if (action === "Profiles") {
        await page.getByRole("link", { name: "Profiles", exact: true }).tap();
        await expect(page).toHaveURL(/\/workflows/);
      }
    }
    if (action === "permanent absence" || action === "wrong ID") {
      await expect(summary.getByRole("button", { name: "Saving" })).toHaveCount(0, {
        timeout: 10_000,
      });
      await expect(summary.getByText("Unavailable")).toBeVisible();
      await expect(summary.getByRole("link", { name: "Shots" })).toHaveCount(0);
      await expect(summary.getByLabel("espresso telemetry monitor")).toBeVisible();
    } else {
      await expect(summary).toBeHidden();
    }
    await page.clock.fastForward(30_000);
    await expect(page.getByText(/Saved ·/)).toHaveCount(0);
    expect(reads).toEqual(Array(action === "permanent absence" ? 6 : 1).fill(url));
    await info.attach("recap-reads", {
      body: JSON.stringify(reads),
      contentType: "application/json",
    });
    assertNoAppErrors(browserSignals, {
      allowedStatusPaths: [path],
      allowedConsoleSources: [path],
      allowedNetworkFailures: [{ path, method: "GET", failure: "net::ERR_ABORTED" }],
    });
  });
}
