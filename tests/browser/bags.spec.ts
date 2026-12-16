import type { APIRequestContext, Page } from "@playwright/test";
import jsQR from "jsqr";
import { PNG } from "pngjs";
import { assertNoAppErrors, assertNoCriticalOverflow, expect, test } from "./fixtures";

const bridge = "http://127.0.0.1:18080/__control";
const bagLink = (page: Page) => page.getByRole("link", { name: /Coffee bags/ });
const activate = (page: Page, name: string) =>
  page.getByRole("listitem").filter({ hasText: name }).getByRole("button", { name: "Make active" });
async function readRecords(request: APIRequestContext) {
  return (await request.get(`${bridge}/bag-records`)).json();
}

async function scan(page: Page) {
  const png = PNG.sync.read(
    await page.getByRole("img", { name: "Coffee bags QR code" }).screenshot(),
  );
  const url = jsQR(new Uint8ClampedArray(png.data), png.width, png.height)?.data;
  expect(url).toBe(new URL("/?bags=true", page.url()).href);
  return url!;
}

test.describe("coffee bags", () => {
  test.skip(Boolean(process.env.PLAYWRIGHT_REAL_GATEWAY_URL), "Synthetic Bridge only");
  test.skip(
    ({ viewport }) => viewport?.width !== 1024 || viewport.height !== 600,
    "Phone and 7-inch tablet pair",
  );

  test("phone opens the QR bookmark and closes before the tablet sees the shared switch", async ({
    app,
    page,
    request,
    browser,
    browserSignals,
  }) => {
    await app.gotoScenario({ route: "/?dev=true" });
    const workflow = await app.readWorkflow();
    const { visualizer } = await readRecords(request);
    const ids = visualizer.map((bag: { id: string }) => bag.id);
    await request.post(`${bridge}/bag-records`, {
      data: { recentIds: [ids[0], ids[1], ids[2], ids[3]] },
    });
    await bagLink(page).click();
    const url = await scan(page);
    const more = page.getByText(/More bags/);
    await expect(more).toBeVisible();
    const bounds = await more.boundingBox();
    const nav = await page.getByRole("navigation").boundingBox();
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(nav!.y);
    const phone = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const mobile = await phone.newPage();
    const errors: string[] = [];
    mobile.on("pageerror", (error) => errors.push(error.message));
    mobile.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    mobile.on("requestfailed", (req) => errors.push(req.url()));
    mobile.on("response", (res) => {
      if (res.status() >= 400) errors.push(res.url());
    });
    await mobile.goto(url);
    await expect(mobile.getByText("Los Naranjos is active")).toBeVisible();
    await mobile.reload();
    await expect(mobile.getByRole("listitem")).toHaveCount(4);
    await mobile.getByText("More bags", { exact: false }).click();
    await expect(activate(mobile, "Night Shift")).toBeVisible();
    await assertNoCriticalOverflow(mobile);
    await page.goBack();
    await expect(bagLink(page)).toContainText("Los Naranjos");
    const stale = await (await request.get(`${bridge}/bags`)).json();
    await page.route("**/__control/bags", (route) => route.fulfill({ json: stale }));
    let release!: () => void;
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    await mobile.route("**/__control/bags", async (route) => {
      if (route.request().method() === "POST") await waiting;
      await route.continue();
    });
    await activate(mobile, "Night Shift").click();
    await expect(mobile.getByText("Confirming…")).toBeVisible();
    await expect(mobile.getByText("Los Naranjos is active")).toBeVisible();
    release();
    await expect(mobile.getByText("Night Shift is active")).toBeVisible();
    expect(errors).toEqual([]);
    await phone.close();
    await expect(bagLink(page)).toContainText("Los Naranjos");
    await page.getByRole("button", { name: "Start shot simulator" }).click();
    await expect(page.getByTestId("dashboard-tablet-shot-workspace")).toBeVisible();
    expect(await readRecords(request)).toEqual({
      selection: { activeId: ids[4], recentIds: [ids[4], ids[0], ids[1], ids[2]] },
      shots: [ids[4]],
      visualizer,
    });
    await page.unroute("**/__control/bags");
    await page.reload();
    await expect(bagLink(page)).toContainText("Night Shift");
    await bagLink(page).click();
    await expect(activate(page, "Kayon Mountain")).toBeDisabled();
    await expect(page.getByText("Switching is locked during extraction.")).toBeVisible();
    expect(await app.readWorkflow()).toEqual(workflow);
    await assertNoCriticalOverflow(page);
    assertNoAppErrors(browserSignals);
  });

  test("tablet activation stays scoped and a racing phone request is discarded", async ({
    app,
    page,
    browser,
    request,
    browserSignals,
  }) => {
    await app.gotoScenario({ route: "/?dev=true" });
    await bagLink(page).click();
    await expect(page.getByText("No active bag")).toBeVisible();
    await activate(page, "Kiambu").click();
    await expect(page.getByText("Kiambu is active")).toBeVisible();
    const saved = await readRecords(request);
    const phone = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const mobile = await phone.newPage();
    await mobile.goto(await scan(page));
    await mobile.getByText("More bags", { exact: false }).click();
    await page.goBack();
    let release!: () => void;
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    await mobile.route("**/__control/bags", async (route) => {
      if (route.request().method() === "POST") await waiting;
      await route.continue();
    });
    await activate(mobile, "Kayon Mountain").click();
    await expect(mobile.getByText("Confirming…")).toBeVisible();
    await page.getByRole("button", { name: "Start shot simulator" }).click();
    await expect(mobile.getByText("Switching is locked during extraction.")).toBeVisible();
    release();
    await expect(mobile.getByRole("alert")).toContainText("Switch unconfirmed");
    await expect(activate(mobile, "Kayon Mountain")).toBeDisabled();
    await page.getByRole("button", { name: "Stop shot simulator" }).click();
    await expect(activate(mobile, "Kayon Mountain")).toBeEnabled();
    await phone.close();
    expect((await readRecords(request)).selection).toEqual(saved.selection);
    await bagLink(page).click();
    const configure = async (data: Record<string, string>) => {
      await request.post(`${bridge}/bag-records`, { data });
      await page.reload();
    };
    await configure({ account: "guest" });
    await expect(page.getByText("No saved bags in Visualizer.")).toBeVisible();
    await expect(page.getByText(/Kiambu/)).toHaveCount(0);
    await configure({ account: "owner", machine: "second" });
    await expect(page.getByText("No active bag")).toBeVisible();
    await configure({ machine: "counter" });
    await expect(page.getByText("Kiambu is active")).toBeVisible();
    assertNoAppErrors(browserSignals);
  });

  test("brews with no selection and explains unavailable access and storage", async ({
    app,
    page,
    request,
    browserSignals,
  }) => {
    await app.gotoScenario({ route: "/?dev=true" });
    await bagLink(page).click();
    await expect(page.getByText("No active bag")).toBeVisible();
    for (const [status, warning] of [
      ["access", "Visualizer access unavailable"],
      ["storage", "Shared bags unavailable"],
    ]) {
      await request.post(`${bridge}/bag-records`, { data: { status } });
      await expect(page.getByText(warning)).toBeVisible();
      await expect(page.getByRole("button", { name: "Make active" })).toHaveCount(0);
    }
    await request.post(`${bridge}/bag-records`, { data: { status: "ready" } });
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByText("No active bag")).toBeVisible();
    await page.goBack();
    await page.getByRole("button", { name: "Start shot simulator" }).click();
    await expect(page.getByTestId("dashboard-tablet-shot-workspace")).toBeVisible();
    expect((await readRecords(request)).shots).toEqual([null]);
    assertNoAppErrors(browserSignals);
  });
});
