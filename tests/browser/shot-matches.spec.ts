import type { APIRequestContext, Page } from "@playwright/test";
import { assertNoAppErrors, assertNoCriticalOverflow, expect, test } from "./fixtures";

const bridge = "http://127.0.0.1:18080";
const control = bridge + "/__control/shot-matches";

async function brew(page: Page, request: APIRequestContext) {
  await page.getByRole("button", { name: "Start shot simulator" }).click();
  await expect(page.getByTestId("dashboard-tablet-shot-workspace")).toBeVisible();
  const timestamp = async () =>
    Date.parse((await (await request.get(bridge + "/api/v1/machine/state")).json()).timestamp);
  const start = await timestamp();
  await expect
    .poll(async () => (await timestamp()) - start, { timeout: 12000 })
    .toBeGreaterThanOrEqual(5500);
  await page.getByRole("button", { name: "Stop shot simulator" }).click();
  const summary = page.getByTestId("dashboard-tablet-post-shot-summary");
  await expect(summary).toBeVisible();
  await summary.getByRole("button", { name: "Done" }).click();
}

async function activate(phone: Page, name: string) {
  const action = phone
    .getByRole("listitem")
    .filter({ hasText: name })
    .getByRole("button", { name: "Make active" });
  await expect(action).toBeEnabled({ timeout: 6000 });
  await action.click();
  await expect(phone.getByText(name + " is active")).toBeVisible();
}

test.describe("shot matching", () => {
  test.skip(Boolean(process.env.PLAYWRIGHT_REAL_GATEWAY_URL), "Synthetic Bridge only");
  test.skip(
    ({ viewport }) => viewport?.width !== 1024 || viewport.height !== 600,
    "Phone and tablet pair",
  );

  test("keeps two Shots pending until their exact upload IDs arrive in reverse order", async ({
    app,
    page,
    request,
    browser,
    browserSignals,
  }) => {
    await app.gotoScenario({ route: "/?dev=true" });
    const link = page.getByRole("link", { name: /Coffee bags/ });
    const stale = await (await request.get(bridge + "/__control/bags")).json();
    await page.route("**/__control/bags", (route) => route.fulfill({ json: stale }));
    const phone = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const mobile = await phone.newPage();
    const errors: string[] = [];
    mobile.on("pageerror", (e) => errors.push(e.message));
    mobile.on("response", (response) => {
      if (response.status() >= 400) errors.push(response.url());
    });
    await mobile.goto(new URL("/?bags=true", page.url()).href);
    await activate(mobile, "Los Naranjos");
    await expect(link).not.toContainText("Los Naranjos");
    await brew(page, request);
    await mobile.getByText(/More bags/).click();
    await activate(mobile, "Kayon Mountain");
    await page.unroute("**/__control/bags");
    await expect(link).toContainText("Kayon Mountain", { timeout: 6000 });
    await brew(page, request);
    expect(errors).toEqual([]);
    await phone.close();
    await page.getByRole("navigation").getByRole("link", { name: "Shots" }).click();
    const records = await (await request.get(control)).json();
    expect(records.requests).toEqual([]);
    expect(records.events).toHaveLength(2);
    const [first, second] = records.events;
    const local = async () => (await request.get(bridge + "/api/v1/shots/" + first.shotId)).json();
    const original = await local();
    expect(original.measurements.length).toBeGreaterThan(5);
    const pending = page.getByText("Pending · Waiting for upload ID");
    await expect(pending).toHaveCount(2);
    await expect(pending.nth(1)).toBeInViewport();
    const refresh = page.getByRole("button", { name: "Refresh shot history" });
    const deliver = async (event: unknown) => {
      const response = await request.post(control, { data: { event } });
      expect(response.ok()).toBe(true);
      await refresh.click();
      return response.json();
    };
    const secondSaved = await deliver(second);
    expect(secondSaved.remote[1]).toMatchObject({
      id: second.visualizerId,
      coffee_bag_id: stale.bags[1].id,
    });
    await expect(
      page.getByRole("button", { name: /Kayon Mountain.*Linked in Visualizer/ }),
    ).toBeVisible();
    await expect(pending).toHaveCount(1);
    await expect(page.getByRole("button", { name: /Los Naranjos.*Pending/ })).toBeVisible();
    const firstSaved = await deliver(first);
    expect(firstSaved.remote[0]).toMatchObject({
      id: first.visualizerId,
      coffee_bag_id: stale.bags[0].id,
    });
    const linked = page.getByRole("button", {
      name: /Los Naranjos.*2026-11-14.*Linked in Visualizer/,
    });
    await expect(linked).toBeVisible();
    await linked.click();
    await expect(page).toHaveURL(new RegExp("shotId=" + first.shotId));
    await expect(page.getByLabel("espresso telemetry monitor")).toBeVisible();
    expect(await local()).toEqual(original);
    await assertNoCriticalOverflow(page);
    assertNoAppErrors(browserSignals);
  });

  for (const [mode, notice] of [
    ["denied", "Check Visualizer write access"],
    ["ignored", "Not confirmed · Check Visualizer"],
    ["unknown", "Bag conflict · Review in Visualizer"],
  ]) {
    test(
      "explains " + mode + " without confirming the link or blocking brew",
      async ({ app, page, request, browserSignals }) => {
        await app.gotoScenario({ route: "/?dev=true" });
        await request.post(control, { data: { mode } });
        const library = await (await request.get(bridge + "/__control/bags")).json();
        await request.post(bridge + "/__control/bag-records", {
          data: { recentIds: [library.bags[0].id] },
        });
        await brew(page, request);
        const { events } = await (await request.get(control)).json();
        await request.post(control, { data: { event: events[0] } });
        await expect(page.getByRole("button", { name: "Start shot simulator" })).toBeEnabled();
        await page.getByRole("navigation").getByRole("link", { name: "Shots" }).click();
        await expect(page.getByText(notice)).toBeInViewport();
        await expect(page.getByText("Linked in Visualizer")).toHaveCount(0);
        assertNoAppErrors(browserSignals);
      },
    );
  }
});
