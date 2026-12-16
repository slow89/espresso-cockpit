import type { APIRequestContext, Page } from "@playwright/test";
import { assertNoAppErrors, assertNoCriticalOverflow, expect, test } from "./fixtures";

const bridge = "http://127.0.0.1:18080";
const control = bridge + "/__control/shot-matches";

async function brew(page: Page, request: APIRequestContext, minimumMs = 6500) {
  const response = page.waitForResponse(
    (r) => r.url().endsWith("/api/v1/machine/state/espresso") && r.request().method() === "PUT",
  );
  await page.getByRole("button", { name: "Start shot simulator" }).click();
  await expect(page.getByTestId("dashboard-tablet-shot-workspace")).toBeVisible();
  const timestamp = async () =>
    Date.parse((await (await request.get(bridge + "/api/v1/machine/state")).json()).timestamp);
  const start = Date.parse((await (await response).json()).timestamp);
  await expect
    .poll(async () => (await timestamp()) - start, { timeout: 12000, intervals: [100] })
    .toBeGreaterThanOrEqual(minimumMs);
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

  test("keeps a short extraction local and links only the eligible Shot to the phone's Light roast", async ({
    app,
    page,
    request,
    browser,
    browserSignals,
  }, info) => {
    await app.gotoScenario({ route: "/?dev=true" });
    const phone = await browser.newPage({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const errors: string[] = [];
    phone.on("pageerror", (error) => errors.push(error.message));
    phone.on("response", (response) => {
      if (response.status() >= 400) errors.push(response.url());
    });
    await phone.goto(new URL("/?bags=true", page.url()).href);
    await phone.getByRole("button", { name: "Add bag" }).click();
    await phone.getByLabel("Roaster").fill("Solstice");
    await phone.getByLabel("Coffee name").fill("Orchard");
    await phone.getByLabel("Roast level").fill("Light");
    await phone.screenshot({ path: info.outputPath("phone.png") });
    await phone.getByRole("button", { name: "Save & activate" }).click();
    await expect(phone.getByText("Orchard is active")).toBeVisible();
    expect(errors).toEqual([]);
    await phone.close();
    await expect(page.getByRole("link", { name: /Coffee bags/ })).toContainText("Orchard", {
      timeout: 8000,
    });
    const records = await (await request.get(bridge + "/__control/bag-records")).json();
    const bag = records.visualizer.at(-1);
    expect(records.selection.activeId).toBe(bag.id);
    expect(bag.roast_level).toBe("Light");
    const history = async () => (await (await request.get(bridge + "/api/v1/shots")).json()).items;
    const initial = await history();
    await brew(page, request, 5000);
    const afterShort = await history();
    expect(afterShort).toHaveLength(initial.length + 1);
    const [short] = afterShort;
    expect(short.bagMatch).toBeUndefined();
    expect(await (await request.get(control)).json()).toEqual({
      events: [],
      remote: [],
      requests: [],
    });
    await brew(page, request);
    const [eligible, local] = await history();
    expect(local.id).toBe(short.id);
    const { events } = await (await request.get(control)).json();
    expect(events).toHaveLength(1);
    const [event] = events;
    expect(event.shotId).toBe(eligible.id);
    for (const delivery of [event, event, { ...event, type: "shotBackSynced" }]) {
      const result = await request.post(control, { data: { event: delivery } });
      const { remote, requests } = await result.json();
      expect(remote).toMatchObject([
        { id: event.visualizerId, coffee_bag_id: bag.id, roast_level: "Light" },
      ]);
      expect(requests.filter((r: { method: string }) => r.method === "PATCH")).toHaveLength(1);
    }
    await page.getByRole("navigation").getByRole("link", { name: "Shots" }).click();
    await expect(page.getByRole("button", { name: /Orchard.*Linked in Visualizer/ })).toBeVisible();
    await expect(page.getByText(/Brew bag/)).toHaveCount(1);
    assertNoAppErrors(browserSignals);
  });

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
