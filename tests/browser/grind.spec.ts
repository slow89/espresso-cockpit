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
      await page.getByRole("button", { name: "Increase grind" }).tap();
      await expect(field).toHaveValue("2.4");
      await page.reload();
      await expect(field).toHaveValue("2.4");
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

test("shows the saved grind when a Workflow update lands during the shot", async ({
  app,
  browserSignals,
  page,
  context,
  request,
}, info) => {
  await app.gotoScenario({ route: "/?dev=true", scenarioId: "dashboard-idle" });
  const field = page.getByLabel("Grind setting", { exact: true });
  await expect(field).toHaveValue("5.2");
  const original = await app.readWorkflow();
  const peer = await context.newPage();
  await peer.goto(page.url());
  await expect(peer.getByLabel("Grind setting")).toHaveValue("5.2");
  const started = page.getByTestId("dashboard-tablet-shot-workspace");
  await peer.route("**/api/v1/workflow", async (route) => {
    if (route.request().method() === "PUT") await started.waitFor();
    await route.continue();
  });
  const pending = peer.waitForRequest(
    (r) => r.url().endsWith("/api/v1/workflow") && r.method() === "PUT",
  );
  await peer.getByRole("button", { name: "Increase grind" }).tap();
  expect((await pending).postDataJSON()).toEqual({ context: { grinderSetting: "5.3" } });
  await page.bringToFront();
  await brew(page, request, 6500, false);
  const summary = page.getByTestId("dashboard-tablet-post-shot-summary");
  await expect(summary.getByText("Saved · 5.3")).toBeVisible();
  const expected = { ...original, context: { ...original.context, grinderSetting: "5.3" } };
  expect(await app.readWorkflow()).toEqual(expected);
  const latest = await (await request.get(bridge + "/api/v1/shots/latest")).json();
  const shot = await (await request.get(bridge + "/api/v1/shots/" + latest.id)).json();
  expect(shot).toMatchObject(latest);
  expect(shot.workflow).toEqual(expected);
  await info.attach("mid-brew", {
    body: JSON.stringify({ original, shot }),
    contentType: "application/json",
  });
  await assertNoCriticalOverflow(page);
  await peer.close();
  assertNoAppErrors(browserSignals);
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
