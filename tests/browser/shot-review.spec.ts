import type { APIRequestContext, Page, WebSocketRoute } from "@playwright/test";
import type { ShotDetailRecord } from "../../src/rest/types";
import {
  assertBottomNavReachable,
  assertTabletSizing,
  assertNoAppErrors,
  assertNoCriticalOverflow,
  expect,
  test,
} from "./fixtures";

test("@smoke reviews the same shot in recap and History only after espresso ends", async ({
  app,
  browserSignals,
  page,
  request,
}, testInfo) => {
  test.skip(!testInfo.project.name.startsWith("tablet"));
  const { machine, scale, shot } = await openShot(page, request, () =>
    app.gotoScenario({ scenarioId: "history-default", route: "/" }),
  );
  const slider = page.getByRole("slider", { name: "Shot time" });
  for (const point of shot.measurements) {
    machine.send(JSON.stringify(point.machine));
    scale.send(JSON.stringify(point.scale));
    if (point.scale?.weight === 36) {
      if (testInfo.project.name !== "tablet-sm-landscape") {
        await expect(page.getByLabel("Cup yield")).toContainText("36.0 g of 36 g");
      }
      await expect(page.locator('[data-brew-mode="shot"]')).toBeVisible();
      await expect(slider).toHaveCount(0);
    }
  }
  const last = shot.measurements.at(-1)!;
  if (testInfo.project.name !== "tablet-sm-landscape") {
    await expect(page.getByLabel("Cup yield")).toContainText("36.4 g of 36 g");
  }
  await expect(page.locator('[data-brew-mode="shot"]')).toBeVisible();
  await expect(slider).toHaveCount(0);
  machine.send(JSON.stringify({ ...last.machine, state: { state: "idle", substate: "ready" } }));
  const summary = page.getByTestId("dashboard-tablet-post-shot-summary");
  await expect(summary).toBeVisible();
  for (const surface of ["recap", "history"]) {
    if (surface === "history") {
      await summary.getByRole("link", { name: "Shots", exact: true }).tap();
      await expect(page).toHaveURL(/\/history/);
    }
    await expect(slider).toBeInViewport({ ratio: 1 });
    await expect(slider).toHaveAttribute(
      "aria-valuetext",
      "30.0 s, Taper, Pressure 0.0 bar, Flow 0.0 ml/s, Yield 36.4 g",
    );
    await slider.tap({ position: { x: 5, y: 50 } });
    await expect(slider).toHaveAttribute("aria-valuenow", "0");
    const origin = await slider.getByText("0s", { exact: true }).boundingBox();
    const end = await slider.getByText("30s", { exact: true }).boundingBox();
    const startX = origin!.x + origin!.width / 2;
    const endX = end!.x + end!.width / 2;
    const y = origin!.y - 30;
    await page.mouse.move(startX, y);
    await page.mouse.down();
    await page.mouse.move(startX + ((endX - startX) * 2) / 3, y, { steps: 8 });
    await page.mouse.up();
    await expect(slider).toHaveAttribute(
      "aria-valuetext",
      "20.0 s, Pouring, Pressure 7.4 bar, Flow 2.8 ml/s, Yield 20.4 g",
    );
    await assertTabletSizing(slider);
    const facts = surface === "recap" ? summary : page.locator(".history-summary");
    await expect(facts.getByText("36.4 g", { exact: true })).toBeVisible();
    await expect(facts.getByText("30.0s", { exact: true })).toBeVisible();
    await assertBottomNavReachable(page);
    await assertNoCriticalOverflow(page);
    await page.screenshot({ path: testInfo.outputPath(surface + ".png") });
    if (testInfo.project.name === "tablet-7-landscape") {
      await page.setViewportSize({ width: 800, height: 480 });
      await expect(slider).toBeInViewport({ ratio: 1 });
      await expect(facts.getByText("30.0s", { exact: true })).toBeInViewport({ ratio: 1 });
      await assertTabletSizing(slider);
      if (surface === "recap") {
        const rail = summary.getByRole("complementary");
        expect(
          await rail.evaluate((element) => element.scrollWidth - element.clientWidth),
        ).toBeLessThanOrEqual(1);
        await expect(summary.getByRole("button", { name: "Done" })).toBeInViewport({ ratio: 1 });
      }
      await assertBottomNavReachable(page);
      await assertNoCriticalOverflow(page);
      await page.screenshot({ path: testInfo.outputPath(surface + "-short.png") });
      await page.setViewportSize({ width: 1024, height: 600 });
    }
  }
  assertReviewRequests(browserSignals);
});

for (const variant of [
  "dropout",
  "idle lead-in",
  "partial timer",
  "post-end yield",
  "high yield",
]) {
  test(`reviews the same shot with ${variant} in recap and History`, async ({
    app,
    browserSignals,
    page,
    request,
  }, testInfo) => {
    test.skip(!testInfo.project.name.startsWith("tablet"));
    if (testInfo.project.name === "tablet-7-landscape") {
      await page.setViewportSize({ width: 800, height: 480 });
    }
    const { machine, scale, shot } = await openShot(page, request, () =>
      app.gotoScenario({ scenarioId: "history-default", route: "/" }),
    );
    const points = shot.measurements;
    const stamp = (seconds: number) =>
      new Date(Date.parse(points[0]!.machine.timestamp) + seconds * 1000).toISOString();
    const idle = { state: "idle", substate: "ready" } as const;
    if (variant === "idle lead-in") {
      points.unshift({
        machine: { ...points[0]!.machine, timestamp: stamp(-5), state: idle },
        scale: null,
        volume: null,
      });
    }
    if (variant === "dropout") {
      const lastScale = points.find((p) => p.scale?.timerValue === 10000)!.scale;
      for (const point of points) {
        if (point.scale!.timerValue! > 10000) point.scale = lastScale;
      }
    }
    if (variant === "partial timer") {
      for (const point of points) {
        const timer = point.scale!.timerValue!;
        point.scale!.timerValue = timer % 2000 ? null : timer + 500;
      }
    }
    const last = points.at(-1)!;
    if (variant === "high yield") {
      last.machine.timestamp = stamp(125);
      last.scale = { ...last.scale!, timestamp: stamp(125), timerValue: 125000, weight: 125.5 };
    }
    const end = { ...last.machine, state: idle };
    if (variant === "post-end yield") {
      points.push({
        machine: { ...end, timestamp: stamp(31) },
        scale: { ...last.scale!, timestamp: stamp(31), timerValue: 31000, weight: 37.2 },
        volume: null,
      });
    }
    await page.route("**/api/v1/shots/shot-1", (route) => route.fulfill({ json: shot }));
    let previousScale: string | undefined;
    for (const point of points) {
      machine.send(JSON.stringify(point.machine));
      if (point.scale && previousScale !== point.scale.timestamp)
        scale.send(JSON.stringify(point.scale));
      previousScale = point.scale?.timestamp;
    }
    if (variant !== "post-end yield") machine.send(JSON.stringify(end));
    const summary = page.getByTestId("dashboard-tablet-post-shot-summary");
    const slider = page.getByRole("slider", { name: "Shot time" });
    const duration = variant === "high yield" ? 125 : 30;
    const final =
      variant === "dropout" ? "unavailable" : variant === "high yield" ? "125.5 g" : "36.4 g";
    for (const surface of ["recap", "history"]) {
      if (surface === "history") {
        await summary.getByRole("link", { name: "Shots", exact: true }).tap();
        await expect(page).toHaveURL(/\/history/);
      }
      const facts =
        surface === "recap" ? summary.getByRole("complementary") : page.locator(".history-summary");
      await expect(facts).toBeVisible();
      await expect(slider).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath(surface + ".png") });
      expect
        .soft(await slider.getAttribute("aria-valuetext"))
        .toBe(`${duration}.0 s, Taper, Pressure 0.0 bar, Flow 0.0 ml/s, Yield ${final}`);
      expect.soft(await facts.innerText()).toContain(`${duration}.0s`);
      const weight = variant === "post-end yield" && surface === "history" ? "37.2 g" : final;
      expect.soft(await facts.innerText()).toContain(weight === "unavailable" ? "--.- g" : weight);
      expect
        .soft(
          await slider.evaluate((el) => {
            const box = el.getBoundingClientRect();
            return [...el.querySelectorAll("text")]
              .filter((t) => {
                const r = t.getBoundingClientRect();
                return r.left < box.left - 1 || r.right > box.right + 1;
              })
              .map((t) => t.textContent);
          }),
        )
        .toEqual([]);
      await slider.press("Home");
      expect
        .soft(await slider.getAttribute("aria-valuetext"))
        .toBe("0.0 s, Preinfusion, Pressure 0.0 bar, Flow 0.0 ml/s, Yield 0.0 g");
      await slider.press("End");
      for (let i = 0; i < 6; i++) await slider.press("ArrowLeft");
      expect
        .soft(await slider.getAttribute("aria-valuetext"))
        .toBe(
          `20.0 s, Pouring, Pressure 7.4 bar, Flow 2.8 ml/s, Yield ${variant === "dropout" ? "unavailable" : "20.4 g"}`,
        );
      if (variant === "dropout") {
        await page.screenshot({ path: testInfo.outputPath(surface + "-gap.png") });
        for (let i = 0; i < 5; i++) await slider.press("ArrowLeft");
        expect
          .soft(await slider.getAttribute("aria-valuetext"))
          .toContain("10.0 s, Pouring, Pressure 9.1 bar, Flow 2.4 ml/s, Yield 3.2 g");
      }
    }
    assertReviewRequests(browserSignals);
  });
}

function assertReviewRequests(signals: Parameters<typeof assertNoAppErrors>[0]) {
  // StrictMode can cancel the first detail GET when it remounts Recap in development.
  const dev = process.env.PLAYWRIGHT_PRODUCTION !== "1";
  expect(signals.networkErrors.length).toBeLessThanOrEqual(dev ? 1 : 0);
  assertNoAppErrors(signals, {
    allowedNetworkFailures: [
      {
        method: "GET",
        path: "http://127.0.0.1:18080/api/v1/shots/shot-1",
        failure: "net::ERR_ABORTED",
      },
    ],
  });
}

async function openShot(page: Page, request: APIRequestContext, start: () => Promise<void>) {
  let shotState: WebSocketRoute | undefined;
  await page.routeWebSocket("**/ws/v1/machine/shotState", (socket) => {
    shotState = socket;
  });
  let machine: WebSocketRoute | undefined;
  let scale: WebSocketRoute | undefined;
  await page.routeWebSocket("**/ws/v1/machine/snapshot", (socket) => {
    machine = socket;
  });
  await page.routeWebSocket("**/ws/v1/scale/snapshot", (socket) => {
    scale = socket;
  });
  await start();
  const shot: ShotDetailRecord = await (
    await request.get("http://127.0.0.1:18080/api/v1/shots/shot-1")
  ).json();
  await expect.poll(() => Boolean(machine && scale && shotState)).toBe(true);
  shotState!.send(
    JSON.stringify({
      event: "state",
      state: "pouring",
      timestamp: shot.measurements[1]!.machine.timestamp,
      shotId: shot.id,
      scaleConnected: true,
      scaleLost: false,
      machineHasAutonomousSAW: false,
    }),
  );
  return { machine: machine!, scale: scale!, shot };
}
