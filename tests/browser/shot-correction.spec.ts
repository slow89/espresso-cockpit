import type { APIRequestContext, Browser, Page } from "@playwright/test";
import { brew } from "./brew-simulator";
import { assertNoAppErrors, expect, test } from "./fixtures";

const bridge = "http://127.0.0.1:18080";
const control = bridge + "/__control/shot-matches";
const records = bridge + "/__control/bag-records";

async function inspect(request: APIRequestContext) {
  return (await request.get(control)).json();
}

async function phoneFor(browser: Browser, page: Page) {
  const phone = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const errors: string[] = [];
  phone.on("pageerror", (e) => errors.push(e.message));
  phone.on("response", (r) => {
    if (r.status() >= 400) errors.push(r.url());
  });
  phone.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await phone.goto(page.url());
  return { phone, errors };
}

const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name });
const change = (page: Page) => button(page, /^Change shot bag/);
const pick = (page: Page, name: RegExp) =>
  page.getByRole("dialog").getByRole("button", { name }).tap();
const shots = (page: Page) =>
  page.getByRole("navigation").getByRole("link", { name: "Shots" }).tap();

test.describe("correct one shot", () => {
  test.skip(Boolean(process.env.PLAYWRIGHT_REAL_GATEWAY_URL), "Fake Bridge only");
  test.skip(
    ({ viewport }) => viewport?.width !== 1024 || viewport.height !== 600,
    "Phone and tablet pair",
  );

  test("recovers two pending assignments after the phone closes and leaves a remote conflict for review", async ({
    app,
    request,
    browser,
    page,
    browserSignals,
  }, info) => {
    test.setTimeout(75_000);
    await app.gotoScenario({ route: "/?dev=true" });
    const [a, b, c] = (await (await request.get(bridge + "/__control/bags")).json()).bags;
    await request.post(records, { data: { recentIds: [a.id, b.id, c.id] } });
    const simulate = async (data: unknown) => {
      const response = await request.post(control, { data });
      expect(response.ok()).toBe(true);
      return response.json();
    };
    await brew(page, request);
    const { phone, errors } = await phoneFor(browser, page);
    await phone.goto(new URL("/?bags=true", page.url()).href);
    await phone
      .getByRole("listitem")
      .filter({ hasText: "Kayon Mountain" })
      .getByRole("button", { name: "Make active" })
      .tap();
    await expect(phone.getByText("Kayon Mountain is active")).toBeVisible();
    await expect(page.getByRole("link", { name: /Coffee bags/ })).toContainText("Kayon Mountain");
    await brew(page, request);
    const {
      events: [first, second],
    } = await inspect(request);
    await simulate({ offline: true, event: second });
    await simulate({ event: first });
    await phone.goto(new URL("/history", page.url()).href);
    await shots(page);
    await expect(phone.getByText("Pending sync")).toHaveCount(2);
    await change(phone).nth(1).tap();
    await pick(phone, /La Primavera.*2026-11-04/);
    await expect(change(phone).nth(1)).toContainText("La Primavera");
    await expect(change(page).nth(1)).toContainText("La Primavera");
    await expect(phone.getByText("Pending sync").nth(1)).toBeInViewport();
    await phone.screenshot({ path: info.outputPath("offline-phone.png") });
    expect(errors).toEqual([]);
    await phone.close();
    await simulate({ restart: true });
    await page.reload();
    await expect(page.getByText("Pending sync")).toHaveCount(2);
    await expect(change(page).first()).toContainText("Kayon Mountain");
    await expect(change(page).nth(1)).toContainText("La Primavera");
    await page.screenshot({ path: info.outputPath("restarted.png") });
    expect((await inspect(request)).requests).toEqual([]);
    await simulate({ mode: "loseResponse", offline: false });
    await expect(page.getByText("Linked in Visualizer")).toHaveCount(2);
    await page.screenshot({ path: info.outputPath("recovered.png") });
    const saved = await simulate({ replayResponse: true });
    expect(saved.events).toEqual([first, second]);
    expect(saved.remote).toMatchObject([
      { id: first.visualizerId, coffee_bag_id: c.id },
      { id: second.visualizerId, coffee_bag_id: b.id },
    ]);
    for (const event of [first, second]) {
      expect(
        saved.requests
          .filter((r: { path: string }) => r.path === "/shots/" + event.visualizerId)
          .map((r: { method: string }) => r.method),
      ).toEqual(["GET", "PATCH", "GET"]);
    }
    await simulate({ offline: true });
    await change(page).nth(1).tap();
    await pick(page, /Los Naranjos/);
    await expect(page.getByText("Pending sync")).toBeVisible();
    await simulate({ edit: { visualizerId: first.visualizerId, bagId: b.id }, offline: false });
    await expect(page.getByText("Bag conflict · Review in Visualizer")).toBeInViewport();
    await expect(change(page).nth(1)).toContainText("Kayon Mountain");
    const conflict = await simulate({
      event: { ...first, type: "shotBackSynced" },
      replayResponse: true,
    });
    expect(conflict.remote[0].coffee_bag_id).toBe(b.id);
    expect(conflict.requests.filter((r: { method: string }) => r.method === "PATCH")).toHaveLength(
      2,
    );
    await page.screenshot({ path: info.outputPath("conflict.png") });
    await page.goto("/?dev=true");
    await expect(button(page, "Start shot simulator")).toBeEnabled();
    assertNoAppErrors(browserSignals);
  });

  test("edits the older shot from phone history and restores it without switching the next brew", async ({
    app,
    request,
    browser,
    page,
    browserSignals,
  }, info) => {
    await app.gotoScenario({ route: "/?dev=true" });
    const library = await (await request.get(bridge + "/__control/bags")).json();
    const [a, b, c, d] = library.bags;
    await request.post(records, { data: { recentIds: [a.id, b.id, c.id, d.id] } });
    const workflow = await app.readWorkflow();
    for (let i = 0; i < 2; i++) {
      await brew(page, request);
      const { events } = await inspect(request);
      await request.post(control, { data: { event: events[i] } });
    }
    const original = await inspect(request);
    const { phone, errors } = await phoneFor(browser, page);
    await shots(phone);
    await shots(page);
    for (const device of [phone, page]) {
      await expect(change(device)).toHaveCount(2);
      await expect(device.getByText("Linked in Visualizer")).toHaveCount(2);
    }
    await change(phone).nth(1).tap();
    const dialog = phone.getByRole("dialog");
    await expect(dialog.getByRole("button")).toHaveCount(5);
    await expect(dialog.getByText(/2026-11-10/)).toBeVisible();
    await phone.screenshot({ path: info.outputPath("phone-picker.png") });
    await pick(phone, /Kayon Mountain/);
    await expect(button(phone, "Undo")).toBeInViewport();
    for (const device of [phone, page]) {
      await expect(change(device).first()).toContainText("Los Naranjos");
      await expect(change(device).nth(1)).toContainText("Kayon Mountain");
    }
    await phone.screenshot({ path: info.outputPath("phone-history.png") });
    await page.screenshot({ path: info.outputPath("tablet-history.png") });
    const saved = await inspect(request);
    expect(saved.remote[0]).toMatchObject({
      coffee_bag_id: b.id,
      telemetry: original.remote[0].telemetry,
    });
    expect(saved.remote[1]).toEqual(original.remote[1]);
    expect((await (await request.get(records)).json()).selection).toEqual({
      activeId: a.id,
      recentIds: [b.id, a.id, c.id, d.id],
    });
    await page.goto("/?bags=true");
    await expect(page.getByText("Los Naranjos is active")).toBeVisible();
    await button(phone, "Undo").tap();
    await expect(button(phone, "Undo")).toHaveCount(0);
    await expect(change(phone).nth(1)).toContainText("Los Naranjos");
    await page.goto("/history");
    await expect(change(page).nth(1)).toContainText("Los Naranjos");
    expect((await inspect(request)).remote).toEqual(original.remote);
    expect(await app.readWorkflow()).toEqual(workflow);
    expect(errors).toEqual([]);
    await phone.close();
    assertNoAppErrors(browserSignals);
  });

  test("keeps a phone summary assignment through delayed save and upload, then verifies a clear on the tablet", async ({
    app,
    request,
    browser,
    page,
    browserSignals,
  }, info) => {
    await page.addInitScript(() => {
      localStorage.setItem(
        "espresso-cockpit-shot-analysis",
        JSON.stringify({
          version: 0,
          state: {
            provider: "openai-compatible",
            baseUrl: "http://127.0.0.1:18080/fixture-ai",
            model: "synthetic",
          },
        }),
      );
    });
    await page.route("**/fixture-ai/chat/completions", (route) =>
      route.fulfill({
        json: {
          choices: [
            {
              index: 0,
              finish_reason: "stop",
              message: {
                role: "assistant",
                content: JSON.stringify({
                  diagnosis: "The shot tasted balanced.",
                  primary: {
                    action: "Keep the grind",
                    detail: "No change",
                    rationale: "Repeat this recipe.",
                  },
                  secondary: null,
                }),
              },
            },
          ],
        },
      }),
    );
    await app.gotoScenario({ route: "/?dev=true" });
    const { phone, errors } = await phoneFor(browser, page);
    await request.post(control, { data: { holdSave: true } });
    await brew(page, request, 6500, false);
    await button(page, "Balanced").tap();
    await button(page, "Analyze").tap();
    await expect(page.getByText("The shot tasted balanced.")).toBeVisible();
    await button(phone, "Assign bag").tap();
    await pick(phone, /Night Shift/);
    await expect(change(page)).toContainText("Night Shift");
    await expect(page.getByText("Pending · Waiting for shot")).toBeVisible();
    expect((await inspect(request)).events).toEqual([]);
    await request.post(control, { data: { holdSave: false } });
    await expect(phone.getByText("Pending · Waiting for upload ID")).toBeVisible();
    const {
      events: [event],
    } = await inspect(request);
    await request.post(control, { data: { event: { type: event.type, shotId: event.shotId } } });
    expect((await inspect(request)).requests).toEqual([]);
    await request.post(control, { data: { event } });
    await expect(button(phone, "Undo")).toBeVisible();
    await expect(page.getByText("Linked in Visualizer")).toBeVisible();
    await phone.screenshot({ path: info.outputPath("phone-summary.png") });
    await button(phone, "Undo").tap();
    await expect(page.getByText("No bag linked")).toBeVisible();
    expect((await inspect(request)).remote[0].coffee_bag_id).toBeNull();
    await button(page, "Assign bag").tap();
    await page.getByText("All bags").tap();
    await pick(page, /Los Naranjos/);
    await expect(button(page, "Undo")).toBeVisible();
    await expect(page.getByText("The shot tasted balanced.")).toBeVisible();
    await expect(button(page, "Balanced")).toHaveAttribute("aria-pressed", "true");
    await request.post(control, { data: { mode: "staleRead" } });
    await button(page, "Undo").tap();
    await expect(page.getByText("Not confirmed · Check Visualizer")).toBeVisible();
    await expect(button(page, "Undo")).toHaveCount(0);
    expect((await inspect(request)).remote[0].bean_type).toBe("Los Naranjos");
    await button(page, "Done").tap();
    await expect(button(page, "Start shot simulator")).toBeEnabled();
    expect(errors).toEqual([]);
    await phone.close();
    assertNoAppErrors(browserSignals);
  });

  test("invalidates an open picker and stale Undo on competing edits, and shows a failed change", async ({
    app,
    page,
    request,
    browser,
    browserSignals,
  }) => {
    await app.gotoScenario({ route: "/?dev=true" });
    const [a, b, c] = (await (await request.get(bridge + "/__control/bags")).json()).bags;
    await request.post(records, { data: { recentIds: [a.id, b.id, c.id] } });
    await brew(page, request);
    const [event] = (await inspect(request)).events;
    await request.post(control, { data: { event } });
    await shots(page);
    const { phone, errors } = await phoneFor(browser, page);
    await expect(change(phone)).toContainText("Los Naranjos");
    await change(phone).tap();
    await change(page).tap();
    await pick(page, /Kayon Mountain/);
    await expect(button(page, "Undo")).toBeVisible();
    await expect(phone.getByText(/This shot changed/)).toBeVisible();
    await button(phone, "Close").tap();
    await change(phone).tap();
    await pick(phone, /La Primavera/);
    await expect(button(page, "Undo")).toHaveCount(0);
    await expect(change(page)).toContainText("La Primavera");
    await expect(button(phone, "Undo")).toBeVisible();
    await request.post(control, {
      data: { edit: { visualizerId: event.visualizerId, bagId: a.id } },
    });
    await expect(button(phone, "Undo")).toHaveCount(0);
    await expect(change(phone)).toContainText("Los Naranjos");
    await expect(change(page)).toContainText("Los Naranjos");
    await request.post(control, { data: { mode: "denied" } });
    await change(page).tap();
    await pick(page, /Kayon Mountain/);
    await expect(page.getByText("Check Visualizer write access")).toBeVisible();
    expect((await inspect(request)).remote[0].coffee_bag_id).toBe(a.id);
    expect(errors).toEqual([]);
    await phone.close();
    assertNoAppErrors(browserSignals);
  });
});
