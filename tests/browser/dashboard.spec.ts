import type { WebSocketRoute } from "@playwright/test";
import {
  assertBottomNavReachable,
  assertNoAppErrors,
  assertNoCriticalOverflow,
  expect,
  test,
} from "./fixtures";

test.describe("dashboard", () => {
  function usesTabletShotLayout(projectName: string) {
    return projectName === "tablet-sm-portrait" || projectName === "tablet-7-landscape";
  }

  function isTabletProject(projectName: string) {
    return usesTabletShotLayout(projectName) || projectName === "tablet-sm-landscape";
  }

  test("@smoke renders the idle tablet workspace without layout regressions", async ({
    app,
    browserSignals,
    page,
  }, testInfo) => {
    await app.gotoScenario({
      route: "/",
      scenarioId: "dashboard-idle",
    });

    if (isTabletProject(testInfo.project.name)) {
      await expect(page.getByTestId("dashboard-tablet-prep-board")).toBeVisible();
    } else {
      await expect(page.getByTestId("dashboard-desktop-workspace")).toBeVisible();
    }
    await expect(page.getByRole("button", { name: "Sleep machine" })).toBeVisible();
    await assertBottomNavReachable(page);
    await assertNoCriticalOverflow(page);
    assertNoAppErrors(browserSignals);

    if (isTabletProject(testInfo.project.name)) {
      await expect(page).toHaveScreenshot("dashboard-idle.png");
    }
  });

  test("@smoke switches to the shot workspace when telemetry begins streaming", async ({
    app,
    browserSignals,
    page,
  }, testInfo) => {
    await app.gotoScenario({
      route: "/",
      scenarioId: "dashboard-active-shot",
    });

    if (isTabletProject(testInfo.project.name)) {
      await expect(page.getByTestId("dashboard-tablet-prep-board")).toBeVisible();
    } else {
      await expect(page.getByTestId("dashboard-desktop-workspace")).toBeVisible();
    }
    await app.advanceStep();
    if (usesTabletShotLayout(testInfo.project.name)) {
      await expect(page.getByTestId("dashboard-tablet-shot-workspace")).toBeVisible();
      const cup = page.getByTestId("dashboard-shot-summary");
      await expect(cup).toBeInViewport({ ratio: 1 });
      await expect(cup).toContainText("20.6 g left");
      await expect(cup).toContainText("15.4 g of 36 g");
    } else {
      await expect(page.getByTestId("dashboard-desktop-workspace")).toBeVisible();
      await expect(
        page.getByTestId("dashboard-desktop-workspace").getByLabel("espresso telemetry monitor"),
      ).toBeVisible();
    }
    await assertBottomNavReachable(page);
    await assertNoCriticalOverflow(page);
    assertNoAppErrors(browserSignals);

    if (isTabletProject(testInfo.project.name)) {
      await expect(page).toHaveScreenshot("dashboard-shot-active.png");
    }
  });

  test("shows current yield and phase even before a new chart band fits its label", async ({
    app,
    page,
    browserSignals,
  }, testInfo) => {
    test.skip(!usesTabletShotLayout(testInfo.project.name));
    let machine: WebSocketRoute | undefined;
    let scale: WebSocketRoute | undefined;
    await page.routeWebSocket("**/ws/v1/machine/snapshot", (socket) => {
      machine = socket;
    });
    await page.routeWebSocket("**/ws/v1/scale/snapshot", (socket) => {
      scale = socket;
    });
    const stamp = (seconds: number) =>
      new Date(Date.UTC(2026, 2, 28, 20, 0, seconds)).toISOString();
    const initial = { timestamp: stamp(0), state: { state: "espresso", substate: "preinfusion" } };
    let snapshot: object;
    await page.route("**/api/v1/machine/state", async (route) => {
      const response = await route.fetch();
      snapshot = { ...(await response.json()), ...initial };
      await route.fulfill({ response, json: snapshot });
    });
    await app.gotoScenario({ route: "/", scenarioId: "dashboard-idle" });
    const cup = page.getByTestId("dashboard-shot-summary");
    await expect(cup).toBeVisible();
    await expect.poll(() => Boolean(machine && scale)).toBe(true);
    scale!.send(JSON.stringify({ timestamp: stamp(-60), weight: 39.2 }));
    await expect(page.getByText("39.2 g", { exact: true }).first()).toBeVisible();
    await expect(cup).toContainText("No reading");
    await expect(cup).toContainText("Target 36 g");
    await expect(cup).not.toContainText(/39\.2|left|over|1:/);
    await expect(
      page.getByTestId("dashboard-tablet-shot-workspace").locator('[data-reading="Timeline"]'),
    ).toContainText("—");
    const phase = page.getByTestId("dashboard-tablet-prep-status");
    for (let second = 0; second <= 12; second++) {
      machine!.send(JSON.stringify({ ...snapshot!, timestamp: stamp(second) }));
    }
    await expect(phase.getByText("Espresso / Preinfusion")).toBeInViewport();
    await expect(cup).toContainText("No reading");
    machine!.send(
      JSON.stringify({
        ...snapshot!,
        timestamp: stamp(13),
        state: { state: "espresso", substate: "pouring" },
      }),
    );
    const pouring = phase.getByText("Espresso / Pouring");
    await expect(pouring).toBeInViewport({ ratio: 1 });
    expect(
      await pouring.evaluate((element) => parseFloat(getComputedStyle(element).fontSize)),
    ).toBeGreaterThanOrEqual(14);
    scale!.send(JSON.stringify({ timestamp: stamp(14), weight: 36.05 }));
    await expect(cup).toContainText("36.0 g of 36 g");
    await expect(cup).toContainText("0.0 g left");
    machine!.send(
      JSON.stringify({
        ...snapshot!,
        timestamp: stamp(15),
        state: { state: "idle", substate: "ready" },
      }),
    );
    const recap = page.getByTestId("dashboard-tablet-post-shot-summary");
    await expect(recap.getByRole("slider", { name: "Shot time" })).toHaveAttribute(
      "aria-valuetext",
      /Yield unavailable/,
    );
    await expect(recap).toContainText("--.- g");
    await expect(recap).not.toContainText("39.2");
    assertNoAppErrors(browserSignals);
  });

  test("@smoke keeps the landscape presets and machine status in reach through a shot", async ({
    app,
    browserSignals,
    page,
  }, testInfo) => {
    test.skip(!["tablet-7-landscape", "tablet-sm-landscape"].includes(testInfo.project.name));

    await app.gotoScenario({ route: "/", scenarioId: "dashboard-active-shot" });
    const board = page.getByTestId("dashboard-tablet-prep-board");
    const status = page.getByTestId("dashboard-tablet-prep-status");
    await expect(status).toContainText("Idle / Ready");
    await expect(status).toBeInViewport({ ratio: 1 });
    const ready = await status.boundingBox();

    const controls = board.getByRole("group").getByRole("button");
    await expect(controls).toHaveCount(36);
    for (const control of await controls.all()) {
      await expect(control).toBeInViewport({ ratio: 1 });
      const box = await control.boundingBox();
      expect(Math.min(box?.height ?? 0, box?.width ?? 0)).toBeGreaterThanOrEqual(48);
    }

    await board.getByRole("button", { name: "200ml" }).tap();
    await expect.poll(async () => (await app.readWorkflow()).hotWaterData?.volume).toBe(200);
    await expect(status).toContainText("Idle / Ready");
    expect(await status.boundingBox()).toEqual(ready);

    await app.advanceStep();
    await expect(status).toContainText("Espresso / Pouring");
    expect(await status.boundingBox()).toEqual(ready);
    await expect(page.getByRole("button", { name: "Tare" })).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("button", { name: "Use dose" })).toBeInViewport({ ratio: 1 });
    await assertBottomNavReachable(page);
    assertNoAppErrors(browserSignals);
  });

  test("starts a simulator shot from the dashboard dev control", async ({
    app,
    browserSignals,
    page,
  }, testInfo) => {
    test.skip(!usesTabletShotLayout(testInfo.project.name));

    await app.gotoScenario({
      route: "/?dev=true",
      scenarioId: "dashboard-idle",
    });

    await page.getByRole("button", { name: "Start shot simulator" }).click();

    await expect(page.getByTestId("dashboard-tablet-shot-workspace")).toBeVisible();
    await expect(page.getByRole("button", { name: "Stop shot simulator" })).toBeVisible();
    await assertBottomNavReachable(page);
    await assertNoCriticalOverflow(page);
    assertNoAppErrors(browserSignals, {
      allowedNetworkPaths: ["/api/v1/machine/state/espresso"],
    });
  });

  test("shows the sleep screen and wakes back into the main workspace", async ({
    app,
    browserSignals,
    page,
  }, testInfo) => {
    await app.gotoScenario({
      route: "/",
      scenarioId: "dashboard-sleeping",
    });

    await expect(page.getByTestId("dashboard-sleep-screen")).toBeVisible();
    await page.getByRole("button", { name: "Turn on machine" }).click({ noWaitAfter: true });
    if (isTabletProject(testInfo.project.name)) {
      await expect(page.getByTestId("dashboard-tablet-prep-board")).toBeVisible();
    } else {
      await expect(page.getByTestId("dashboard-desktop-workspace")).toBeVisible();
    }
    await assertBottomNavReachable(page);
    assertNoAppErrors(browserSignals, {
      allowedNetworkPaths: ["/api/v1/machine/state/idle"],
    });
  });

  test("shows the post-shot summary after a meaningful shot ends", async ({
    app,
    browserSignals,
    page,
  }, testInfo) => {
    test.skip(!usesTabletShotLayout(testInfo.project.name));

    await app.gotoScenario({
      route: "/",
      scenarioId: "dashboard-post-shot-summary",
    });

    await app.advanceStep();
    await expect(page.getByTestId("dashboard-tablet-shot-workspace")).toBeVisible();
    await app.advanceStep();
    await expect(page.getByText("18.6 g").first()).toBeVisible();
    await app.advanceStep();
    await app.advanceStep();

    const summary = page.getByTestId("dashboard-tablet-post-shot-summary");

    await expect(summary).toBeVisible();
    await expect(page.getByTestId("dashboard-shot-summary")).toHaveCount(0);
    await expect(summary.getByText("House")).toBeVisible();
    await expect(summary.getByText("6.0s")).toBeVisible();
    await expect(summary.getByText("18.6 g")).toBeVisible();
    await expect(summary.getByText("-17.4 g")).toBeVisible();
    await expect(summary.getByRole("button", { name: "Saving" })).toBeVisible();
    await expect(summary.getByLabel("espresso telemetry monitor")).toBeVisible();
    await expect(summary.getByRole("button", { name: "Analyze" })).toBeInViewport();
    await expect(page.getByTestId("dashboard-tablet-prep-board")).toBeHidden();
    await assertBottomNavReachable(page);
    await assertNoCriticalOverflow(page);
    assertNoAppErrors(browserSignals);

    await summary.getByRole("button", { name: "Done" }).click();
    await expect(summary).toBeHidden();
    await expect(page.getByTestId("dashboard-tablet-prep-board")).toBeVisible();
  });

  test("keeps a disconnected scale visible through a pull and clears it on reconnect", async ({
    app,
    browserSignals,
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "tablet-7-landscape");
    let scale: WebSocketRoute | undefined;
    await page.routeWebSocket("**/ws/v1/scale/snapshot", (socket) => {
      scale = socket;
    });
    await app.gotoScenario({ route: "/", scenarioId: "dashboard-active-shot" });
    await expect.poll(() => Boolean(scale)).toBe(true);
    const reading = JSON.stringify({ timestamp: "2026-03-28T20:00:08.000Z", weight: 15.4 });
    scale!.send(reading);
    const weight = page.getByText("15.4 g", { exact: true });
    await expect(weight).toBeVisible();
    scale!.send(JSON.stringify({ status: "disconnected" }));
    const warning = page.getByText("Scale disconnected", { exact: true });
    await expect(warning).toBeInViewport({ ratio: 1 });
    await expect(weight).toHaveCount(0);
    await expect(page.getByText("--.- g", { exact: true })).toHaveCount(0);

    await app.advanceStep();
    const cup = page.getByTestId("dashboard-shot-summary");
    await expect(cup).toContainText("No reading");
    const refresh = page.getByRole("button", { name: "Refresh" });
    for (const [width, height] of [
      [1024, 600],
      [800, 480],
      [390, 844],
      [320, 640],
    ]) {
      await page.setViewportSize({ width, height });
      await expect(warning).toBeInViewport({ ratio: 1 });
      await expect(refresh).toBeInViewport({ ratio: 1 });
      const labelRight = await warning.evaluate((label) => {
        const range = document.createRange();
        range.selectNodeContents(label);
        return range.getBoundingClientRect().right;
      });
      const button = await refresh.boundingBox();
      expect(labelRight).toBeLessThanOrEqual(button!.x);
      expect(Math.min(button!.width, button!.height)).toBeGreaterThanOrEqual(48);
    }
    await page.setViewportSize({ width: 1024, height: 600 });
    scale!.send(reading);
    await expect(warning).toHaveCount(0);
    await expect(cup).toContainText("15.4 g of 36 g");
    await expect(page.getByRole("button", { name: "Tare" })).toBeVisible();

    scale!.send(JSON.stringify({ status: "disconnected" }));
    await expect(warning).toBeVisible();
    await expect(weight).toHaveCount(0);
    await expect(cup).toContainText("No reading");
    assertNoAppErrors(browserSignals);
  });

  test("keeps Refresh focused and announces a scale scan once", async ({
    app,
    browserSignals,
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "tablet-7-landscape");
    let devices: WebSocketRoute;
    await page.routeWebSocket("**/ws/v1/scale/snapshot", (socket) => {
      socket.send(JSON.stringify({ status: "disconnected" }));
    });
    function reportScan(scanning: boolean) {
      devices.send(
        JSON.stringify({
          devices: [{ id: "scale-1", type: "scale", name: "Scale", state: "disconnected" }],
          scanning,
          timestamp: new Date().toISOString(),
        }),
      );
    }
    await page.routeWebSocket("**/ws/v1/devices", (socket) => {
      devices = socket;
      reportScan(false);
    });
    await app.gotoScenario({ route: "/", scenarioId: "dashboard-idle" });
    const status = page.getByRole("status").filter({ hasText: "Scale disconnected" });
    const refresh = page.getByRole("button", { name: "Refresh" });
    await expect(status).toHaveText("Scale disconnected");
    await refresh.press("Enter");
    await expect(refresh).toHaveText("Refresh");
    reportScan(true);
    await expect(refresh).toBeDisabled();
    await expect(refresh).toBeFocused();
    await expect(refresh).toHaveText("Scanning…");
    reportScan(true);
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Sleep machine" })).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(refresh).toBeFocused();
    await expect(status).toHaveText("Scale disconnected Scanning…");
    expect((await page.locator("body").ariaSnapshot()).match(/Scanning…/g)).toHaveLength(1);
    reportScan(false);
    await expect(status).toHaveText("Scale disconnected");
    await expect(refresh).toBeEnabled();
    await expect(refresh).toBeFocused();
    assertNoAppErrors(browserSignals);
  });

  test("keeps Sleep in reach when the scale disconnects on narrow screens", async ({
    app,
    browserSignals,
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await app.gotoScenario({ route: "/", scenarioId: "dashboard-idle" });
    const sleep = page.getByRole("button", { name: "Sleep machine" });
    await expect(page.getByRole("button", { name: "Use dose" })).toBeInViewport({
      ratio: 1,
      timeout: 20000,
    });
    await page.evaluate(() => document.fonts.ready);
    await expect(sleep).toBeInViewport({ ratio: 1 });
    const connected = await sleep.boundingBox();
    expect.soft(connected?.height ?? 0).toBeGreaterThanOrEqual(44);

    await app.loadScenario("dashboard-no-scale");
    await expect(page.getByRole("button", { name: "Refresh" })).toBeInViewport({ ratio: 1 });
    await expect(sleep).toBeInViewport({ ratio: 1 });
    expect(await sleep.boundingBox()).toEqual(connected);
    assertNoAppErrors(browserSignals);
  });

  test("surfaces unpaired-scale guidance on tablet", async ({ app, browserSignals, page }) => {
    await app.gotoScenario({
      route: "/",
      scenarioId: "dashboard-no-scale",
    });

    await expect(page.getByText("No scale paired")).toBeVisible();
    await expect(page.getByRole("button", { name: "Refresh" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Tare" })).toBeHidden();
    assertNoAppErrors(browserSignals);
  });

  test("shows the low-water overlay when the reservoir falls below the alert threshold", async ({
    app,
    browserSignals,
    page,
  }) => {
    await app.gotoScenario({
      route: "/",
      scenarioId: "dashboard-low-water",
    });

    await expect(page.getByLabel("Water tank low")).toBeVisible();
    await expect(page.getByText("Refill the tank!")).toBeVisible();
    assertNoAppErrors(browserSignals);
  });

  test("keeps the desktop rail mounted on wide screens", async ({
    app,
    browserSignals,
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-wide");

    await app.gotoScenario({
      route: "/",
      scenarioId: "dashboard-idle",
    });

    await expect(page.getByTestId("dashboard-desktop-workspace")).toBeVisible();
    await expect(page.getByRole("button", { name: "Decrease Dose" })).toBeVisible();
    await assertNoCriticalOverflow(page);
    assertNoAppErrors(browserSignals);
  });

  test("handles malformed machine stream payloads without a page crash", async ({
    app,
    browserSignals,
    page,
  }, testInfo) => {
    await app.gotoScenario({
      route: "/",
      scenarioId: "dashboard-malformed-machine-stream",
    });

    await app.advanceStep();
    await expect(page.getByRole("button", { name: "Sleep machine" })).toBeVisible();
    if (isTabletProject(testInfo.project.name)) {
      await expect(page.getByTestId("dashboard-tablet-prep-board")).toBeVisible();
    } else {
      await expect(page.getByTestId("dashboard-desktop-workspace")).toBeVisible();
    }
    assertNoAppErrors(browserSignals);
  });
});
