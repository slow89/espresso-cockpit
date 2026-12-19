import { assertBottomNavReachable, assertNoAppErrors, expect, test } from "./fixtures";

const wakePath = "/api/v1/machine/state/idle";
const clip = "/gnocchi/Gnocchi-Pulls-a-Shot-DE1.mp4";

test.describe("Gnocchi", () => {
  test("rotates the three sleep scenes only during visible time without waking", async ({
    app,
    browserSignals,
    page,
  }, info) => {
    const writes: string[] = [];
    page.on("request", (req) => {
      if (req.method() === "PUT" && req.url().includes("/machine/state/")) writes.push(req.url());
    });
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

  test("plays the silent clip once after a tap and yields to live low water", async ({
    app,
    browserSignals,
    page,
  }, info) => {
    const writes: string[] = [];
    page.on("request", (req) => {
      if (req.method() === "PUT" && req.url().includes("/machine/state/"))
        writes.push(new URL(req.url()).pathname);
    });
    await app.gotoScenario({ scenarioId: "dashboard-sleeping" });
    const video = page.locator("video");
    await expect(video).toHaveCount(0);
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

  test("can skip immediately and ends naturally on a fresh wake", async ({
    app,
    browserSignals,
    page,
  }) => {
    await app.gotoScenario({ scenarioId: "dashboard-sleeping" });
    const wake = page.getByRole("button", { name: "Turn on machine" });
    const skip = page.getByRole("button", { name: "Skip startup video" });
    await wake.click();
    await skip.click();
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
    await expect(page.getByRole("button", { name: "Sleep machine" })).toBeEnabled();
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
    const videos: string[] = [];
    page.on("request", (req) => {
      if (req.url().endsWith(clip)) videos.push(req.url());
    });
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
