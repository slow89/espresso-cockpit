import type { APIRequestContext, Browser, Page } from "@playwright/test";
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
    await button(phone, "Save & activate").click();
    await expect(phone.getByRole("alert")).toContainText("already exists");
    expect(await records(request)).toEqual(before);
    expect(errors).toEqual([]);
    await phone.close();
    assertNoAppErrors(browserSignals);
  });
});
