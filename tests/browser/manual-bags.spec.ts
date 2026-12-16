import type { APIRequestContext, Browser, Page } from "@playwright/test";
import { brew } from "./brew-simulator";
import { assertNoAppErrors, assertNoCriticalOverflow, expect, test } from "./fixtures";

const bridge = "http://127.0.0.1:18080/__control";
const records = async (request: APIRequestContext) =>
  (await request.get(bridge + "/bag-records")).json();
const roasters = async (request: APIRequestContext) =>
  (await request.get(bridge + "/roasters")).json();
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function openPhone(browser: Browser, tablet: Page) {
  const phone = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const errors: string[] = [];
  phone.on("pageerror", (error) => errors.push(error.message));
  phone.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  phone.on("response", (response) => {
    if (response.status() >= 400) errors.push(response.url());
  });
  phone.on("requestfailed", (request) => errors.push(request.url()));
  await phone.goto(new URL("/?bags=true", tablet.url()).href);
  await button(phone, "Add bag").click();
  return { phone, errors };
}

async function enterNames(phone: Page) {
  await phone.getByLabel("Roaster").fill("Solstice");
  await phone.getByLabel("Coffee name").fill("Orchard");
}

test.describe("manual coffee bags", () => {
  test.skip(Boolean(process.env.PLAYWRIGHT_REAL_GATEWAY_URL), "Synthetic Bridge only");
  test.skip(
    ({ viewport }) => viewport?.width !== 1024 || viewport.height !== 600,
    "Phone and tablet pair",
  );

  test("reuses a reviewed roast and keeps both roast histories separate", async ({
    app,
    page,
    browser,
    request,
    browserSignals,
  }, info) => {
    await app.gotoScenario({ route: "/?dev=true" });
    const { phone, errors } = await openPhone(browser, page);
    const initial = await records(request);
    const original = initial.visualizer[2];
    const control = bridge + "/shot-matches";
    async function brewAndLink() {
      await brew(page, request);
      const { events } = await (await request.get(control)).json();
      await request.post(control, { data: { event: events.at(-1) } });
      return (await (await request.get(control)).json()).remote;
    }
    const writes: string[] = [];
    phone.on("request", (r) => {
      if (r.method() === "POST" && r.url().startsWith(bridge)) writes.push(r.url());
    });
    await phone.getByLabel("Roaster").fill("  CEDAR   hill ");
    await phone.getByLabel("Coffee name").fill(" la   Primavera ");
    await expect(phone.getByText("Which roast do you have?")).toBeVisible();
    await expect(button(phone, "Reuse roast")).toHaveCount(2);
    await expect(phone.getByText(/2026-10-08/)).toBeVisible();
    await expect(phone.getByText(/2026-11-04/)).toBeVisible();
    await expect(button(phone, "Save & activate")).toBeDisabled();
    await assertNoCriticalOverflow(phone);
    await phone.screenshot({ path: info.outputPath("ambiguous.png") });
    await phone.getByText("About shared edits").click();
    await expect(phone.getByText(/every linked Shot in the background/)).toBeInViewport({
      ratio: 1,
    });
    await phone.screenshot({ path: info.outputPath("warning.png") });
    await button(phone, "Cancel").click();
    expect(await records(request)).toEqual(initial);
    await button(phone, "Add bag").click();
    await phone.getByLabel("Roaster").fill("  CEDAR   hill ");
    await phone.getByLabel("Coffee name").fill(" la   Primavera ");
    await phone.getByLabel("Roast date").fill(original.roast_date);
    await phone.getByLabel("Personal notes").fill("Discard this draft");
    await phone.getByLabel("Roast date").scrollIntoViewIfNeeded();
    await phone.screenshot({ path: info.outputPath("exact.png") });
    await expect(button(phone, "Reuse roast")).toHaveCount(1);
    await button(phone, "Reuse roast").tap();
    await expect(phone.getByText("La Primavera is active")).toBeVisible();
    expect(writes).toEqual([bridge + "/bags"]);
    const reused = await records(request);
    expect(reused.visualizer).toEqual(initial.visualizer);
    expect(reused.selection.activeId).toBe(original.id);
    const link = page.getByRole("link", { name: /Coffee bags/ });
    await expect(link).toContainText("La Primavera");
    const [first] = await brewAndLink();
    expect(first).toMatchObject({ coffee_bag_id: original.id, roast_date: original.roast_date });
    await phone
      .getByRole("listitem")
      .filter({ hasText: original.roast_date })
      .getByRole("button", { name: "New roast" })
      .tap();
    await expect(phone.getByLabel("Roast date")).toHaveValue("");
    await phone.screenshot({ path: info.outputPath("prefill.png") });
    await expect(phone.getByLabel("Varietal")).toHaveValue("Bourbon");
    await expect(phone.getByLabel("Origin (country)")).toHaveValue("Colombia");
    await expect(phone.getByLabel("Printed tasting notes")).toHaveValue("Peach, jasmine");
    await expect(phone.getByLabel("Personal notes")).toHaveValue("");
    await expect(button(phone, "Save & activate")).toBeDisabled();
    await phone.getByLabel("Roast date").fill("2026-12-02");
    await phone.getByLabel("Varietal").fill("Pink Bourbon");
    await phone.screenshot({ path: info.outputPath("new.png") });
    await button(phone, "Save & activate").tap();
    await expect(phone.getByText(/Cedar Hill · 2026-12-02/)).toBeVisible();
    const created = await records(request);
    const latest = created.visualizer.at(-1);
    expect(created.visualizer.slice(0, -1)).toEqual(initial.visualizer);
    expect(latest.id).not.toBe(original.id);
    expect(latest).toMatchObject({
      roaster_id: original.roaster_id,
      name: original.name,
      roast_date: "2026-12-02",
      variety: "Pink Bourbon",
      tasting_notes: original.tasting_notes,
      metadata: null,
    });
    expect(latest).not.toHaveProperty("notes");
    expect(latest).not.toHaveProperty("image");
    expect(created.selection.activeId).toBe(latest.id);
    expect((await (await request.get(control)).json()).remote).toEqual([first]);
    await phone.screenshot({ path: info.outputPath("two-roasts.png") });
    const remote = await brewAndLink();
    expect(remote).toHaveLength(2);
    expect(remote[0]).toEqual(first);
    expect(remote[1].id).not.toBe(first.id);
    expect(remote[1]).toMatchObject({ coffee_bag_id: latest.id, roast_date: latest.roast_date });
    await page.getByRole("navigation").getByRole("link", { name: "Shots" }).click();
    for (const date of [original.roast_date, latest.roast_date]) {
      await expect(
        page.getByRole("button", {
          name: new RegExp("La Primavera.*" + date + ".*Linked in Visualizer"),
        }),
      ).toBeInViewport();
    }
    await assertNoCriticalOverflow(page);
    expect(errors).toEqual([]);
    await phone.close();
    assertNoAppErrors(browserSignals);
  });

  test("suggests close names, refuses archived reuse and recovers from a rejected switch", async ({
    app,
    page,
    browser,
    request,
    browserSignals,
  }) => {
    await app.gotoScenario({ route: "/?bags=true" });
    const { visualizer } = await records(request);
    await request.post(bridge + "/bag-records", { data: { archivedIds: [visualizer[2].id] } });
    const initial = await records(request);
    const { phone, errors } = await openPhone(browser, page);
    await phone.getByLabel("Roaster").fill("Cedar Hill");
    await phone.getByLabel("Coffee name").fill("La Primaverx");
    await expect(phone.getByText("Similar coffees")).toBeVisible();
    await expect(button(phone, "Save & activate")).toBeEnabled();
    await phone.getByLabel("Coffee name").fill("La Primavera");
    await phone.getByLabel("Roast date").fill("2026-11-04");
    await expect(phone.getByText(/· Archived/)).toBeVisible();
    await expect(button(phone, "Reuse roast")).toHaveCount(0);
    await expect(button(phone, "Save & activate")).toBeDisabled();
    await phone.getByLabel("Roast date").fill("");
    await app.failNext({
      method: "POST",
      path: "/__control/bags",
      status: 200,
      body: { accepted: false },
    });
    await button(phone, "Reuse roast").click();
    await expect(phone.getByRole("alert")).toContainText("Switch unconfirmed");
    expect(await records(request)).toEqual(initial);
    await button(phone, "Reuse roast").click();
    await expect(phone.getByText("La Primavera is active")).toBeVisible();
    const after = await records(request);
    expect(after.selection.activeId).toEqual(visualizer[5].id);
    expect(after.visualizer).toEqual(initial.visualizer);
    expect(errors).toEqual([]);
    await phone.close();
    assertNoAppErrors(browserSignals);
  });

  test("requires both names and leaves no records on cancel", async ({
    app,
    page,
    browser,
    request,
    browserSignals,
  }) => {
    await app.gotoScenario({ route: "/?bags=true" });
    const before = await records(request);
    const initial = await roasters(request);
    const { phone, errors } = await openPhone(browser, page);
    const save = button(phone, "Save & activate");
    await save.click();
    await expect(phone.getByLabel("Roaster")).toBeFocused();
    await phone.getByLabel("Roaster").fill("New roaster");
    await phone.getByLabel("Coffee name").fill("   ");
    await save.click();
    await expect(phone.getByLabel("Coffee name")).toBeFocused();
    await phone.getByLabel("Coffee name").fill("Untitled");
    await phone.getByLabel("Coffee name").press("Enter");
    await expect(phone.getByLabel("Varietal")).toBeVisible();
    await button(phone, "Cancel").click();
    await expect(button(phone, "Add bag")).toBeVisible();
    expect(await records(request)).toEqual(before);
    expect(await roasters(request)).toEqual(initial);
    expect(errors).toEqual([]);
    await phone.close();
    assertNoAppErrors(browserSignals);
  });

  test("saves one undated bag and retries only activation after reconnect", async ({
    app,
    page,
    browser,
    request,
    browserSignals,
  }, info) => {
    await app.gotoScenario({ route: "/?dev=true" });
    const { phone, errors } = await openPhone(browser, page);
    const before = await records(request);
    const initial = await roasters(request);
    await enterNames(phone);
    for (const [label, value] of [
      ["Varietal", "Bourbon"],
      ["Origin (country)", "Peru"],
      ["Processing", "Washed"],
      ["Roast level", "Light"],
      ["Printed tasting notes", "Honey, plum"],
      ["Personal notes", "Try finer"],
    ]) {
      await phone.getByLabel(label).fill(value);
    }
    await expect(phone.getByText(/save it undated/)).toBeVisible();
    await assertNoCriticalOverflow(phone);
    await phone.screenshot({ path: info.outputPath("entry.png") });
    await phone.getByText("More details").click();
    for (const [label, value] of [
      ["Region", "Cusco"],
      ["Producer", "Test cooperative"],
      ["Lot", "B12"],
    ])
      await phone.getByLabel(label).fill(value);
    await phone.getByText("More details").click();
    await request.post(bridge + "/roasters", { data: { failNextBag: true } });
    await button(phone, "Save & activate").click();
    await expect(phone.getByRole("alert")).toContainText("Roaster saved");
    expect(await records(request)).toEqual(before);
    const afterFailure = await roasters(request);
    expect(afterFailure).toHaveLength(initial.length + 1);
    await expect(phone.getByLabel("Varietal")).toHaveValue("Bourbon");
    await app.failNext({
      method: "POST",
      path: "/__control/bags",
      status: 200,
      body: { accepted: false },
    });
    const reads: string[] = [];
    phone.on("request", (r) => {
      if (r.url().startsWith(bridge + "/manual-bags/")) reads.push(r.url());
    });
    await button(phone, "Save & activate").click();
    await expect(phone.getByText("Saved, awaiting activation")).toBeVisible();
    const pending = await records(request);
    const bag = pending.visualizer.at(-1);
    expect(pending.visualizer).toHaveLength(before.visualizer.length + 1);
    expect(bag).toMatchObject({
      name: "Orchard",
      roaster_id: afterFailure.at(-1).id,
      roast_date: null,
      variety: "Bourbon",
      country: "Peru",
      processing: "Washed",
      roast_level: "Light",
      tasting_notes: "Honey, plum",
      notes: "Try finer",
      region: "Cusco",
      farmer: "Test cooperative",
      metadata: { Lot: "B12" },
    });
    expect(pending.shots).toEqual([]);
    expect(pending.selection.activeId).toBeNull();
    const readUrl = bridge + "/manual-bags/" + bag.id;
    expect(reads).toEqual([readUrl]);
    await request.post(bridge + "/bag-records", { data: { status: "storage" } });
    const retry = button(phone, "Retry activation");
    await expect(retry).toBeDisabled();
    await expect(phone.getByText(/Reconnect to Bridge/)).toBeVisible();
    await phone.screenshot({ path: info.outputPath("pending.png") });
    await request.post(bridge + "/bag-records", { data: { status: "ready" } });
    await expect(retry).toBeEnabled();
    await retry.click();
    await expect(phone.getByText("Orchard is active")).toBeVisible();
    expect(reads).toEqual([readUrl, readUrl]);
    await phone.screenshot({ path: info.outputPath("active.png") });
    expect(errors).toEqual([]);
    await phone.close();
    await expect(page.getByRole("link", { name: /Coffee bags/ })).toContainText("Orchard");
    expect(await roasters(request)).toEqual(afterFailure);
    expect(await records(request)).toEqual({
      ...pending,
      selection: { activeId: bag.id, recentIds: [bag.id] },
    });
    assertNoAppErrors(browserSignals);
  });

  test("waits for a matching personal bag ID before requesting activation", async ({
    app,
    page,
    browser,
    request,
    browserSignals,
  }) => {
    await app.gotoScenario({ route: "/?bags=true" });
    const { phone, errors } = await openPhone(browser, page);
    await enterNames(phone);
    let switches = 0;
    phone.on("request", (r) => {
      if (r.url() === bridge + "/bags" && r.method() === "POST") switches++;
    });
    await phone.route(
      "**/__control/manual-bags/*",
      async (route) => {
        const response = await route.fetch();
        await route.fulfill({
          json: { ...(await response.json()), id: "11111111-1111-4111-8111-111111111111" },
        });
      },
      { times: 1 },
    );
    await button(phone, "Save & activate").click();
    await expect(phone.getByText("Saved, awaiting activation")).toBeVisible();
    expect(switches).toBe(0);
    expect((await records(request)).selection.activeId).toBeNull();
    await button(phone, "Retry activation").click();
    await expect(page.getByText("Orchard is active")).toBeVisible();
    expect(switches).toBe(1);
    expect(errors).toEqual([]);
    await phone.close();
    assertNoAppErrors(browserSignals);
  });

  test("protects a newer selection and locks retries during extraction", async ({
    app,
    page,
    browser,
    request,
    browserSignals,
  }) => {
    await app.gotoScenario({ route: "/?dev=true" });
    const { phone, errors } = await openPhone(browser, page);
    await enterNames(phone);
    await app.failNext({
      method: "POST",
      path: "/__control/bags",
      status: 200,
      body: { accepted: false },
    });
    await button(phone, "Save & activate").click();
    const retry = button(phone, "Retry activation");
    await expect(retry).toBeEnabled();
    await page.getByRole("button", { name: "Start shot simulator" }).click();
    await expect(retry).toBeDisabled();
    await page.getByRole("button", { name: "Stop shot simulator" }).click();
    await expect(retry).toBeEnabled();
    await page.getByRole("link", { name: /Coffee bags/ }).click();
    await page.getByRole("listitem").filter({ hasText: "Kiambu" }).getByRole("button").click();
    await expect(page.getByText("Kiambu is active")).toBeVisible();
    const newer = await records(request);
    await retry.click();
    await expect(phone.getByRole("alert")).toContainText("newer bag");
    expect(await records(request)).toEqual(newer);
    expect(errors).toEqual([]);
    await phone.close();
    assertNoAppErrors(browserSignals);
  });

  test("reviews a removed custom field and refuses a duplicate roast", async ({
    app,
    page,
    browser,
    request,
    browserSignals,
  }) => {
    await app.gotoScenario({ route: "/?bags=true" });
    const { phone, errors } = await openPhone(browser, page);
    const before = await records(request);
    await phone.getByLabel("Roaster").fill("Cedar Hill");
    await phone.getByLabel("Coffee name").fill("Los Naranjos");
    await phone.getByLabel("Roast date").fill("2026-11-14");
    await phone.getByText("More details").click();
    await phone.getByLabel("Lot").fill("L45");
    await request.post(bridge + "/roasters", { data: { fields: [] } });
    await expect(phone.getByText("Lot · L45")).toBeVisible();
    await expect(button(phone, "Save & activate")).toBeDisabled();
    await button(phone, "Discard unsupported fields").click();
    await expect(button(phone, "Save & activate")).toBeDisabled();
    await expect(phone.getByText("This roast already exists")).toBeVisible();
    await expect(button(phone, "Reuse roast")).toBeEnabled();
    expect(await records(request)).toEqual(before);
    expect(errors).toEqual([]);
    await phone.close();
    assertNoAppErrors(browserSignals);
  });
});
