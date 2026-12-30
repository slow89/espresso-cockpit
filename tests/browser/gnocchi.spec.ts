import type { Page, WebSocketRoute } from "@playwright/test";

import { assertBottomNavReachable, assertNoAppErrors, expect, test } from "./fixtures";

const wakePath = "/api/v1/machine/state/idle";
const clip = "/gnocchi/Gnocchi-Pulls-a-Shot-DE1.mp4";

function trackWake(page: Page) {
  const writes: string[] = [];
  const videos: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "PUT" && request.url().includes("/machine/state/"))
      writes.push(new URL(request.url()).pathname);
    if (request.url().endsWith(clip)) videos.push(request.url());
  });
  return { writes, videos };
}

test.describe("Gnocchi", () => {
  test("rotates the three sleep scenes only during visible time without waking", async ({
    app,
    browserSignals,
    page,
  }, info) => {
    const { writes } = trackWake(page);
    await page.clock.install();
    await app.gotoScenario({ scenarioId: "dashboard-sleeping" });
    const asleep = page.getByRole("button", { name: "Turn on machine" });
    async function scene(name: string) {
      await expect(asleep).toHaveCSS("background-image", new RegExp(name));
      await page.evaluate(async (file) => {
        const image = new Image();
        image.src = file;
        await image.decode();
      }, name);
      await page.screenshot({ path: info.outputPath(name.split("/").pop()!) });
    }
    await scene("/corgi-drinking-espresso.png");
    await page.clock.fastForward(300000);
    const hide = (hidden: boolean) =>
      page.evaluate((value) => {
        Object.defineProperty(document, "hidden", { configurable: true, value });
        document.dispatchEvent(new Event("visibilitychange"));
      }, hidden);
    await hide(true);
    await page.clock.fastForward(1200000);
    await hide(false);
    await page.clock.fastForward(290000);
    await expect(asleep).toHaveCSS("background-image", /corgi-drinking/);
    await page.clock.fastForward(11000);
    await scene("/gnocchi/Shot-Inspector.png");
    await page.clock.fastForward(600000);
    await scene("/gnocchi/Grounds-Control.png");
    await page.clock.fastForward(600000);
    await expect(asleep).toHaveCSS("background-image", /corgi-drinking/);
    expect(writes).toEqual([]);
    assertNoAppErrors(browserSignals);
  });

  test("@smoke plays the silent clip once after a tap and yields to live low water", async ({
    app,
    browserSignals,
    page,
  }, info) => {
    const { writes } = trackWake(page);
    await app.gotoScenario({ scenarioId: "dashboard-sleeping" });
    const video = page.locator("video");
    await expect(video).toHaveCount(0);
    // WebView 91 ignores dynamic viewport units and :has() selectors.
    await page.evaluate(() => {
      for (const style of document.querySelectorAll("style")) {
        style.textContent = style
          .textContent!.replaceAll(":has(", ":unsupported(")
          .replace(/(\d)[dls]v[wh]\b/g, "$1unsupported");
      }
    });
    await page.getByRole("button", { name: "Turn on machine" }).click();
    await expect(video).toBeVisible();
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeGreaterThan(0.2);
    await expect(video).toHaveJSProperty("muted", true);
    await expect(video).toHaveJSProperty("duration", 4);
    await expect(video).toHaveAttribute("src", clip);
    await assertBottomNavReachable(page);
    await page.screenshot({ path: info.outputPath("startup.png") });
    const frame = await video.evaluate((v: HTMLVideoElement) => {
      const { x, y, width, height } = v.getBoundingClientRect();
      const navTop = document.querySelector("nav")!.getBoundingClientRect().top;
      const aspect = v.videoWidth / v.videoHeight;
      return {
        x,
        y,
        width,
        height,
        navTop,
        fit: getComputedStyle(v).objectFit,
        visibleWidth: Math.min(width, height * aspect),
        availableWidth: Math.min(innerWidth, navTop * aspect),
        viewport: innerWidth,
      };
    });
    await info.attach("startup-bounds", {
      body: JSON.stringify(frame),
      contentType: "application/json",
    });
    expect(frame.fit).toBe("contain");
    expect(frame.visibleWidth).toBeGreaterThanOrEqual(frame.availableWidth * 0.97);
    expect(frame.x).toBeGreaterThanOrEqual(0);
    expect(frame.y).toBeGreaterThanOrEqual(0);
    expect(frame.x + frame.width).toBeLessThanOrEqual(frame.viewport);
    expect(frame.y + frame.height).toBeLessThanOrEqual(frame.navTop);
    await expect(page.getByText("Skip", { exact: true })).toBeInViewport();
    await app.loadScenario("dashboard-low-water");
    const alert = page.getByLabel("Water tank low");
    await expect(alert).toContainText("Water level: 8 mm / refill at 25 mm");
    await expect(video).toHaveCount(0);
    await page.evaluate(async () => {
      const image = new Image();
      image.src = "/gnocchi/The-Last-Drop.png";
      await image.decode();
    });
    await page.screenshot({ path: info.outputPath("low-water.png") });
    await alert.getByRole("button").click();
    await expect(alert).toBeHidden();
    await app.loadScenario("dashboard-idle");
    await expect(page.getByText("48.0 mm", { exact: false }).first()).toBeVisible();
    await expect(video).toHaveCount(0);
    expect(writes).toEqual([wakePath]);
    assertNoAppErrors(browserSignals);
  });

  test("@smoke plays on consecutive wakes while the scale is disconnected", async ({
    app,
    browserSignals,
    page,
  }) => {
    await page.routeWebSocket("**/ws/v1/scale/snapshot", (socket) => {
      socket.send(JSON.stringify({ status: "disconnected" }));
    });
    await app.gotoScenario({ scenarioId: "dashboard-idle" });
    const { writes } = trackWake(page);
    const sleep = page.getByRole("button", { name: "Sleep machine" });
    const wake = page.getByRole("button", { name: "Turn on machine" });
    const video = page.locator("video");
    for (let i = 0; i < 2; i++) {
      await expect(page.getByText("Scale disconnected", { exact: true })).toBeVisible();
      await sleep.click();
      await wake.click();
      await expect(video).toBeVisible({ timeout: 2500 });
      await expect
        .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
        .toBeGreaterThan(0.2);
      await page.getByRole("button", { name: "Skip startup video" }).click();
      await expect(sleep).toBeEnabled();
    }
    expect(writes).toEqual([
      "/api/v1/machine/state/sleeping",
      wakePath,
      "/api/v1/machine/state/sleeping",
      wakePath,
    ]);
    assertNoAppErrors(browserSignals);
  });

  test("yields immediately if a reconnected scale drops during playback", async ({
    app,
    browserSignals,
    page,
  }) => {
    let scale: WebSocketRoute | undefined;
    await page.routeWebSocket("**/ws/v1/scale/snapshot", (socket) => {
      scale = socket;
      socket.send(JSON.stringify({ status: "disconnected" }));
    });
    await app.gotoScenario({ scenarioId: "dashboard-sleeping" });
    await page.getByRole("button", { name: "Turn on machine" }).click();
    await expect(page.locator("video")).toBeVisible();
    const warning = page.getByText("Scale disconnected", { exact: true });
    await expect(warning).toBeAttached();
    scale!.send(JSON.stringify({ status: "connected" }));
    await expect(warning).toHaveCount(0);
    await expect(page.locator("video")).toBeVisible();
    scale!.send(JSON.stringify({ status: "disconnected" }));
    await expect(warning).toBeVisible({ timeout: 1000 });
    await expect(page.locator("video")).toHaveCount(0);
    assertNoAppErrors(browserSignals);
  });

  test("keeps Brew open when the dose changes before wake acknowledgement", async ({
    app,
    browserSignals,
    page,
  }) => {
    await app.gotoScenario({ scenarioId: "dashboard-sleeping" });
    const { videos } = trackWake(page);
    const request = page.waitForRequest("**" + wakePath);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**" + wakePath, async (route) => {
      await gate;
      await route.fulfill({ body: "null", contentType: "application/json" });
    });
    await page.getByRole("button", { name: "Turn on machine" }).click();
    await request;
    const refresh = page.waitForResponse("**/api/v1/machine/state");
    try {
      await app.advanceStep();
      await page.getByRole("button", { name: "Increase Dose" }).click();
    } finally {
      release();
    }
    await refresh;
    await app.advanceStep();
    await expect(page.getByText("Heating / Idle", { exact: true }).first()).toBeAttached();
    await expect(page.getByText("19g", { exact: true }).filter({ visible: true })).toBeVisible();
    expect(videos).toEqual([]);
    assertNoAppErrors(browserSignals);
  });

  test("plays once when the wake acknowledgement precedes the first awake snapshot", async ({
    app,
    page,
    browserSignals,
  }) => {
    await app.gotoScenario({ scenarioId: "dashboard-sleeping" });
    const wake = page.getByRole("button", { name: "Turn on machine" });
    await expect(wake).toBeEnabled();
    let requests = 0;
    await page.route("**" + wakePath, (route) => {
      requests++;
      return route.fulfill({ body: "null", contentType: "application/json" });
    });
    const stale = page.waitForResponse(
      (r) => r.url().endsWith("/api/v1/machine/state") && r.request().method() === "GET",
    );
    await wake.click();
    expect((await (await stale).json()).state.state).toBe("sleeping");
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    await expect(page.getByRole("button", { name: "Turning on machine" })).toBeDisabled();
    await app.advanceStep();
    const video = page.locator("video");
    await expect(video).toBeVisible();
    const player = await video.elementHandle();
    for (const phase of ["Heating", "Idle"]) {
      await app.advanceStep();
      await expect(page.getByText(phase + " / Idle", { exact: true }).first()).toBeAttached();
      expect(await player.evaluate((v) => v.isConnected)).toBe(true);
    }
    await app.loadScenario("dashboard-sleeping");
    await expect(wake).toBeEnabled();
    await app.loadScenario("dashboard-idle");
    await expect(page.getByRole("button", { name: "Sleep machine" })).toBeEnabled();
    await expect(video).toHaveCount(0);
    expect(requests).toBe(1);
    assertNoAppErrors(browserSignals);
  });

  for (const interruption of ["slow GET", "hide and reopen", "return to sleep"] as const) {
    test(`drops the local intro on ${interruption} during the wake refresh`, async ({
      app,
      browserSignals,
      page,
    }) => {
      await app.gotoScenario({ scenarioId: "dashboard-sleeping" });
      const wake = page.getByRole("button", { name: "Turn on machine" });
      await expect(wake).toBeEnabled();
      const { writes, videos } = trackWake(page);
      await app.failNext({ method: "PUT", path: wakePath, status: 204, body: {} });
      const state = "**/api/v1/machine/state";
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route(
        state,
        async (route) => {
          await gate;
          await route.continue();
        },
        { times: 1 },
      );
      const pending = page.waitForRequest(state);
      const refreshed = page.waitForResponse(state);
      await wake.click();
      await pending;
      try {
        if (interruption === "slow GET") {
          await new Promise((resolve) => setTimeout(resolve, 1300));
        } else if (interruption === "return to sleep") {
          await app.advanceStep();
          await expect(page.getByRole("button", { name: "Sleep machine" })).toBeEnabled();
          await app.loadScenario("dashboard-sleeping");
        } else {
          await page.evaluate(() => {
            for (const value of [true, false]) {
              Object.defineProperty(document, "hidden", { configurable: true, value });
              document.dispatchEvent(new Event("visibilitychange"));
            }
            Reflect.deleteProperty(document, "hidden");
          });
        }
        await expect(page.getByRole("button", { name: "Turning on machine" })).toBeDisabled();
      } finally {
        release();
      }
      expect((await (await refreshed).json()).state.state).toBe("sleeping");
      await app.advanceStep();
      await expect(page.getByRole("button", { name: "Sleep machine" })).toBeEnabled();
      await expect(page.locator("video")).toHaveCount(0);
      expect(videos).toEqual([]);
      expect(writes).toEqual([wakePath]);
      assertNoAppErrors(browserSignals);
    });
  }

  test("expires an unconfirmed tap, ignores an external wake and plays on the next tap", async ({
    app,
    browserSignals,
    page,
  }) => {
    const { writes, videos } = trackWake(page);
    await app.gotoScenario({ scenarioId: "dashboard-sleeping" });
    await app.failNext({ method: "PUT", path: wakePath, status: 204, body: {} });
    const wake = page.getByRole("button", { name: "Turn on machine" });
    await expect(wake).toBeEnabled();
    const stale = page.waitForResponse("**/api/v1/machine/state");
    await wake.click();
    expect((await (await stale).json()).state.state).toBe("sleeping");
    await expect(page.getByRole("button", { name: "Turning on machine" })).toBeDisabled();
    await expect(wake).toBeEnabled({ timeout: 1500 });
    await app.advanceStep();
    await expect(page.getByRole("button", { name: "Sleep machine" })).toBeEnabled();
    await expect(page.locator("video")).toHaveCount(0);
    expect(videos).toEqual([]);
    await app.loadScenario("dashboard-sleeping");
    await wake.click();
    await expect(page.getByRole("button", { name: "Skip startup video" })).toBeVisible();
    expect(writes).toEqual([wakePath, wakePath]);
    assertNoAppErrors(browserSignals);
  });

  test("@smoke immediately exposes malformed live machine data during playback", async ({
    app,
    browserSignals,
    page,
  }, info) => {
    await app.gotoScenario({ scenarioId: "dashboard-sleeping" });
    await page.getByRole("button", { name: "Turn on machine" }).click();
    await expect(page.locator("video")).toBeVisible();
    await app.loadScenario("dashboard-malformed-machine-stream");
    await expect(page.locator("video")).toBeVisible();
    await app.advanceStep();
    await expect(page.locator("video")).toHaveCount(0, { timeout: 1000 });
    const error = page.getByText("Error", { exact: true }).first();
    await expect(error).toBeInViewport();
    expect(
      await error.evaluate((element) => {
        const box = element.getBoundingClientRect();
        const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return element.contains(top);
      }),
    ).toBe(true);
    await expect(page.getByRole("button", { name: "Sleep machine" })).toBeDisabled();
    await page.screenshot({ path: info.outputPath("live-machine-error.png") });
    await app.loadScenario("dashboard-idle");
    await expect(page.getByRole("button", { name: "Sleep machine" })).toBeEnabled();
    await expect(page.locator("video")).toHaveCount(0);
    assertNoAppErrors(browserSignals);
  });

  test("Tab reaches Skip and visible navigation without reaching covered controls", async ({
    app,
    browserSignals,
    page,
  }, info) => {
    await app.gotoScenario({ scenarioId: "dashboard-sleeping" });
    await page.getByRole("button", { name: "Turn on machine" }).press("Enter");
    const skip = page.getByRole("button", { name: "Skip startup video" });
    await expect(skip).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Brew", exact: true })).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(skip).toBeFocused();
    await page.screenshot({ path: info.outputPath("keyboard-skip.png") });
    await page.keyboard.press("Enter");
    await expect(page.locator("video")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Sleep machine" })).toBeEnabled();
    assertNoAppErrors(browserSignals);
  });

  test("can skip immediately and ends naturally on a fresh wake", async ({
    app,
    browserSignals,
    page,
  }) => {
    await app.gotoScenario({ scenarioId: "dashboard-sleeping" });
    const wake = page.getByRole("button", { name: "Turn on machine" });
    const skip = page.getByRole("button", { name: "Skip startup video" });
    await wake.click();
    await skip.getByText("Skip").click();
    await expect(page.locator("video")).toHaveCount(0);
    await page.getByRole("button", { name: "Sleep machine" }).click();
    await wake.click();
    await expect(skip).toBeVisible();
    await page.locator("video").evaluate(
      (player) =>
        new Promise<void>((resolve) => {
          player.addEventListener("ended", () => resolve(), { once: true });
        }),
    );
    await expect(page.locator("video")).toHaveCount(0, { timeout: 5500 });
    await page.getByRole("button", { name: "Sleep machine" }).click({ timeout: 1000 });
    await expect(wake).toBeEnabled();
    assertNoAppErrors(browserSignals);
  });

  test("restores controls if playback stalls", async ({ app, browserSignals, page }) => {
    await app.gotoScenario({ scenarioId: "dashboard-sleeping" });
    const { writes } = trackWake(page);
    await page.getByRole("button", { name: "Turn on machine" }).click();
    const video = page.locator("video");
    await expect(video).toBeVisible();
    await video.evaluate((player: HTMLVideoElement) => player.pause());
    await expect(video).toHaveCount(0, { timeout: 5500 });
    await expect(page.getByRole("button", { name: "Sleep machine" })).toBeEnabled();
    expect(writes).toEqual([wakePath]);
    assertNoAppErrors(browserSignals);
  });

  test("keeps controls available if the browser cannot decode the clip", async ({
    app,
    browserSignals,
    page,
  }) => {
    await page.route("**" + clip, (route) =>
      route.fulfill({ contentType: "video/mp4", body: "invalid media" }),
    );
    await app.gotoScenario({ scenarioId: "dashboard-sleeping" });
    const requested = page.waitForRequest((req) => req.url().endsWith(clip));
    await page.getByRole("button", { name: "Turn on machine" }).click();
    await requested;
    await expect(page.locator("video")).toHaveCount(0, { timeout: 2500 });
    await expect(page.getByRole("button", { name: "Sleep machine" })).toBeEnabled();
    assertNoAppErrors(browserSignals);
  });

  test("never requests video for a failed wake, an external wake or reduced motion", async ({
    app,
    browserSignals,
    page,
  }) => {
    const { videos } = trackWake(page);
    await app.gotoScenario({ scenarioId: "dashboard-sleeping" });
    const wake = page.getByRole("button", { name: "Turn on machine" });
    await app.failNext({ method: "PUT", path: wakePath, status: 204, body: {} });
    const accepted = page.waitForResponse(
      (r) => r.url().endsWith(wakePath) && r.status() === 204 && r.request().method() === "PUT",
    );
    await wake.click();
    await accepted;
    await expect(wake).toBeEnabled();
    await app.failNext({ method: "PUT", path: wakePath, status: 503, body: { error: "offline" } });
    const failed = page.waitForResponse((r) => r.url().endsWith(wakePath) && r.status() === 503);
    await wake.click();
    await failed;
    await expect(wake).toBeEnabled();
    await app.loadScenario("dashboard-idle");
    const sleep = page.getByRole("button", { name: "Sleep machine" });
    await expect(sleep).toBeEnabled();
    await sleep.click();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await wake.click();
    await expect(sleep).toBeEnabled();
    await expect(page.locator("video")).toHaveCount(0);
    expect(videos).toEqual([]);
    assertNoAppErrors(browserSignals, {
      allowedConsoleSources: [wakePath],
      allowedStatusPaths: [wakePath],
    });
  });
});
