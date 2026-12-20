import type { APIRequestContext, Browser, Page } from "@playwright/test";
import { brew } from "./brew-simulator";
import { assertNoAppErrors, assertNoCriticalOverflow, expect, test } from "./fixtures";

const origin = "http://127.0.0.1:18080";
const bridge = origin + "/__control";
const records = async (request: APIRequestContext) =>
  (await request.get(bridge + "/bag-records")).json();
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const tabletSettings = "espresso-cockpit-shot-analysis";

async function start(browser: Browser, tablet: Page) {
  const phone = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const errors: string[] = [];
  const scans: { image: string; instructions: string }[] = [];
  phone.on("pageerror", (error) => errors.push(error.message));
  phone.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  phone.on("requestfailed", (req) => errors.push(req.url()));
  phone.on("response", (res) => {
    if (res.status() >= 400) errors.push(res.url());
  });
  phone.on("request", (req) => {
    if (req.url() === bridge + "/label-scan" && req.method() === "POST")
      scans.push(req.postDataJSON());
  });
  await phone.goto(new URL("/?bags=true", tablet.url()).href);
  await button(phone, "Add bag").click();
  return { phone, errors, scans };
}

async function label(page: Page, back = false) {
  const data = await page.evaluate((second) => {
    const canvas = document.createElement("canvas");
    canvas.width = 480;
    canvas.height = 360;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = second ? "#1c514d" : "#f4d6a2";
    ctx.fillRect(0, 0, 480, 360);
    ctx.fillStyle = second ? "#fff5df" : "#202e2c";
    ctx.font = "bold 24px sans-serif";
    ctx.fillText("CEDAR HILL    /    COLOMBIA", 32, 60);
    ctx.font = "bold 64px serif";
    ctx.fillText(second ? "Cauca" : "Mistral", 32, 150);
    ctx.font = "30px sans-serif";
    ctx.fillText(second ? "Caturra  ·  Washed" : "Bourbon", 32, 213);
    if (second) ctx.fillText("Apricot, honey", 32, 256);
    ctx.font = "24px sans-serif";
    ctx.fillText(second ? "Roasted on  04 NOV 2026" : "Best before  01 MAY 2027", 32, 320);
    return canvas.toDataURL().split(",")[1];
  }, back);
  return {
    name: back ? "back.png" : "front.png",
    mimeType: "image/png",
    buffer: Buffer.from(data, "base64"),
  };
}

test.describe("phone label photos", () => {
  test.skip(Boolean(process.env.PLAYWRIGHT_REAL_GATEWAY_URL), "Simulated services only");
  test.skip(
    ({ viewport }) => viewport?.width !== 1024 || viewport.height !== 600,
    "Phone and tablet pair",
  );

  test("matches a reviewed scan and keeps the new date and edits through a failed save", async ({
    app,
    page,
    browser,
    request,
    browserSignals,
  }) => {
    await app.gotoScenario({ route: "/?bags=true" });
    const before = await records(request);
    const { phone, errors, scans } = await start(browser, page);
    await phone.getByLabel("Choose photo").setInputFiles(await label(phone));
    await phone.getByRole("checkbox", { name: /Demo Vision/ }).check();
    await app.failNext({
      method: "POST",
      path: "/__control/label-scan",
      status: 200,
      body: {
        roaster: "Cedar Hill",
        name: "Los Naranjos",
        variety: "Caturra",
        date: { kind: "roasted_on", value: "2026-11-14" },
      },
    });
    await button(phone, "Scan photo 1").click();
    await expect(button(phone, "Reuse roast")).toBeVisible();
    await phone.getByLabel("Roast date").fill("2026-12-03");
    await phone.getByLabel("Personal notes").fill("Old notes");
    await expect(phone.getByText(/Different date/)).toBeVisible();
    await button(phone, "New roast").click();
    await expect(phone.getByLabel("Roast date")).toHaveValue("2026-12-03");
    await expect(phone.getByLabel("Varietal")).toHaveValue("Caturra");
    await expect(phone.getByLabel("Printed tasting notes")).toHaveValue("Peach, jasmine");
    await expect(phone.getByLabel("Personal notes")).toHaveValue("");
    await request.post(bridge + "/roasters", { data: { failNextBag: true } });
    await button(phone, "Save & activate").click();
    await expect(phone.getByRole("alert")).toContainText("could not be saved");
    expect(await records(request)).toEqual(before);
    await button(phone, "Save & activate").click();
    await expect(phone.getByText("Los Naranjos is active")).toBeVisible();
    const saved = await records(request);
    expect(saved.visualizer.slice(0, -1)).toEqual(before.visualizer);
    expect(saved.visualizer.at(-1)).toMatchObject({
      name: "Los Naranjos",
      roast_date: "2026-12-03",
      variety: "Caturra",
      image: scans[0].image,
    });
    expect(saved.visualizer.at(-1)).not.toHaveProperty("notes");
    expect(errors).toEqual([]);
    await phone.close();
    assertNoAppErrors(browserSignals);
  });

  test("@smoke reviews two photos, preserves edits and saves just the chosen label on retry", async ({
    app,
    page,
    browser,
    request,
    browserSignals,
  }, info) => {
    await app.gotoScenario({ route: "/?bags=true" });
    const initial = await records(request);
    const settings = JSON.stringify({
      state: { provider: "openai-compatible", model: "tablet-only", apiKey: "synthetic-marker" },
      version: 0,
    });
    await page.evaluate(
      ([key, value]) => localStorage.setItem(key, value),
      [tabletSettings, settings],
    );
    const { phone, errors, scans } = await start(browser, page);
    const camera = phone.getByLabel("Take photo");
    const upload = phone.getByLabel("Choose photo");
    await expect(camera).toHaveAttribute("capture", "environment");
    await expect(upload).not.toHaveAttribute("capture");
    const front = await label(phone);
    await camera.setInputFiles(front);
    const provider = phone.getByRole("checkbox", { name: /Demo Vision/ });
    await expect(provider).not.toBeChecked();
    await provider.check();
    // Reloading during the checkbox tap's heartbeat would cancel the request.
    for (const req of await phone.requests()) {
      if (req.url().endsWith("/api/v1/machine/heartbeat")) {
        const response = await req.response();
        await response?.finished();
      }
    }
    await phone.reload();
    await button(phone, "Add bag").click();
    await expect(phone.getByRole("radio")).toHaveCount(0);
    await camera.setInputFiles(front);
    await expect(provider).toBeChecked();
    await expect(phone.getByRole("radio", { name: /photo 1/ })).toBeChecked();
    const first = await phone.getByAltText("Photo 1").getAttribute("src");
    expect(scans).toEqual([]);
    await button(phone, "Scan photo 1").click();
    await expect(phone.getByLabel("Coffee name")).toHaveValue("Mistral");
    await expect(phone.getByLabel("Varietal")).toHaveValue("Bourbon");
    await expect(phone.getByText(/Uncertain reading/)).toBeVisible();
    await expect(phone.getByLabel("Roast date")).toHaveValue("");
    await phone.getByLabel("Varietal").fill("Pink Bourbon");
    await phone.getByLabel("Personal notes").fill("Try finer");
    await upload.setInputFiles(await label(phone, true));
    const second = await phone.getByAltText("Photo 2").getAttribute("src");
    expect(second).not.toEqual(first);
    await expect(phone.getByRole("radio", { name: /photo 1/ })).toBeChecked();
    expect(scans).toHaveLength(1);
    await button(phone, "Scan photo 2").click();
    await expect(phone.getByText(/Also read “Caturra”/)).toBeVisible();
    await expect(phone.getByLabel("Varietal")).toHaveValue("Pink Bourbon");
    await expect(phone.getByLabel("Processing")).toHaveValue("Washed");
    await expect(phone.getByLabel("Roast date")).toHaveValue("2026-11-04");
    await expect(phone.getByLabel("Personal notes")).toHaveValue("Try finer");
    expect(scans).toEqual(
      [first, second].map((image) => ({
        image,
        instructions: expect.stringContaining("Never use a best-before date"),
      })),
    );
    expect(JSON.stringify(scans)).not.toMatch(/Try finer|Pink Bourbon|synthetic-marker/);
    expect(await records(request)).toEqual(initial);
    await phone.getByText("Make primary").click();
    await assertNoCriticalOverflow(phone);
    await expect(phone.getByText(/Also read “Caturra”/)).toBeInViewport({ ratio: 1 });
    await phone.screenshot({ path: info.outputPath("review.png") });
    await request.post(bridge + "/roasters", { data: { failNextBag: true } });
    await button(phone, "Save & activate").click();
    await expect(phone.getByRole("alert")).toContainText("could not be saved");
    await expect(phone.getByRole("radio", { name: /photo 2/ })).toBeChecked();
    await expect(phone.getByLabel("Varietal")).toHaveValue("Pink Bourbon");
    expect(await records(request)).toEqual(initial);
    await button(phone, "Save & activate").click();
    await expect(phone.getByText("Mistral is active")).toBeVisible();
    const saved = await records(request);
    const bag = saved.visualizer.at(-1);
    expect(saved.visualizer).toHaveLength(initial.visualizer.length + 1);
    expect(bag).toMatchObject({
      name: "Mistral",
      variety: "Pink Bourbon",
      notes: "Try finer",
      image: second,
      region: "Cauca",
      roast_date: "2026-11-04",
    });
    expect(JSON.stringify(saved)).not.toContain(first);
    expect(saved.selection.activeId).toEqual(bag.id);
    for (const device of [phone, page]) {
      const preview = device.getByAltText("Mistral label");
      await expect(preview).toBeVisible();
      await expect
        .poll(() => preview.evaluate((img: HTMLImageElement) => img.naturalWidth))
        .toBe(480);
      await assertNoCriticalOverflow(device);
    }
    expect(await page.evaluate((key) => localStorage.getItem(key), tabletSettings)).toBe(settings);
    expect(
      await phone.evaluate((key) => localStorage.getItem(key) ?? "", tabletSettings),
    ).not.toContain("synthetic-marker");
    await button(phone, "Add bag").click();
    await expect(phone.getByRole("radio")).toHaveCount(0);
    expect(
      await phone.evaluate(() => JSON.stringify([localStorage, sessionStorage])),
    ).not.toContain("data:image");
    expect(errors).toEqual([]);
    await phone.close();
    assertNoAppErrors(browserSignals);
  });

  test("links a partial front label only to its completed shot after a switch and retry", async ({
    app,
    page,
    browser,
    request,
    browserSignals,
  }, info) => {
    await app.gotoScenario({ route: "/?dev=true" });
    const control = bridge + "/shot-matches";
    const matches = async (data?: object) => {
      const response = data ? await request.post(control, { data }) : await request.get(control);
      expect(response.ok()).toBe(true);
      return response.json();
    };
    const history = async () => (await (await request.get(origin + "/api/v1/shots")).json()).items;
    await brew(page, request);
    const previous = await history();
    const before = await matches();
    const [older] = before.events;
    const [original] = before.remote;
    expect(older.shotId).toBe(previous[0].id);
    expect(original).not.toHaveProperty("coffee_bag_id");

    const { phone, errors, scans } = await start(browser, page);
    await phone.getByLabel("Choose photo").setInputFiles(await label(phone));
    await phone.getByRole("checkbox", { name: /Demo Vision/ }).check();
    await button(phone, "Scan photo 1").click();
    await expect(phone.getByLabel("Coffee name")).toHaveValue("Mistral");
    await phone.screenshot({ path: info.outputPath("front.png") });
    await button(phone, "Save & activate").click();
    await expect(phone.getByText("Mistral is active")).toBeVisible();
    const saved = await records(request);
    const bag = saved.visualizer.at(-1);
    expect(bag).toEqual({
      id: saved.selection.activeId,
      roaster_id: expect.any(String),
      roaster: "Cedar Hill",
      name: "Mistral",
      variety: "Bourbon",
      country: "Colombia",
      image: scans[0].image,
      roast_date: null,
      metadata: null,
    });
    expect(errors).toEqual([]);
    await phone.close();

    await matches({ event: older });
    await brew(page, request);
    const { events, requests } = await matches();
    expect(requests).toEqual([]);
    const event = events[1];
    expect(event.shotId).toBe((await history())[0].id);
    const next = saved.visualizer[0].id;
    expect(next).not.toBe(bag.id);
    await request.post(bridge + "/bag-records", { data: { recentIds: [next] } });
    expect((await records(request)).selection.activeId).toBe(next);
    for (const state of ["espresso", "idle"]) {
      const response = await request.put(origin + "/api/v1/machine/state/" + state);
      expect((await response.json()).state.state).toBe(state);
    }

    const lost = await matches({ event, mode: "loseResponse" });
    expect(lost.remote[1].coffee_bag_id).toBe(bag.id);
    const result = await matches({ replayResponse: true, event });
    expect(result.events).toEqual([older, event]);
    const writes = result.requests.filter((r: { method: string }) => r.method === "PATCH");
    expect(writes).toHaveLength(1);
    expect(writes[0].path).toBe("/shots/" + event.visualizerId);
    expect(writes[0].body).toEqual({ shot: { coffee_bag_id: bag.id } });
    expect(result.remote).toHaveLength(2);
    expect(result.remote[0]).toEqual(original);
    expect(result.remote[1]).toMatchObject({
      id: event.visualizerId,
      coffee_bag_id: bag.id,
      bean_brand: "Cedar Hill",
      bean_type: "Mistral",
      roast_date: null,
    });
    expect(result.remote[1]).not.toHaveProperty("roast_level");
    const [linked, ...rest] = await history();
    expect(rest).toEqual(previous);
    expect(linked.id).toBe(event.shotId);
    expect(linked.bagMatch).toEqual({ name: "Mistral", roastDate: null, status: "linked" });
    await page.getByRole("navigation").getByRole("link", { name: "Shots" }).click();
    await expect(page.getByRole("button", { name: /Mistral.*Linked in Visualizer/ })).toBeVisible();
    assertNoAppErrors(browserSignals);
  });

  test("keeps manual entry available after unsupported files, unavailable models and empty readings", async ({
    app,
    page,
    browser,
    request,
    browserSignals,
  }, info) => {
    await app.gotoScenario({ route: "/?bags=true" });
    const initial = await records(request);
    const { phone, errors, scans } = await start(browser, page);
    const upload = phone.getByLabel("Choose photo");
    await upload.setInputFiles({
      name: "label.heic",
      mimeType: "image/heic",
      buffer: Buffer.from("unsupported"),
    });
    await expect(phone.getByText(/Try a JPEG/)).toBeVisible();
    expect(scans).toEqual([]);
    await phone.getByLabel("Roaster").fill("Cedar Hill");
    await upload.setInputFiles(await label(phone));
    await phone.getByRole("checkbox", { name: /Demo Vision/ }).check();
    for (const body of [
      { error: "model unavailable" },
      { date: { kind: "best_before", value: "2027-01-01" } },
    ]) {
      await app.failNext({ method: "POST", path: "/__control/label-scan", status: 200, body });
      await button(phone, "Scan photo 1").click();
      await expect(phone.getByText(/Couldn’t read/)).toBeVisible();
      await expect(phone.getByLabel("Roaster")).toHaveValue("Cedar Hill");
      await expect(phone.getByLabel("Roast date")).toHaveValue("");
    }
    await phone.screenshot({ path: info.outputPath("fallback.png"), fullPage: true });
    await button(phone, "Cancel").click();
    expect(await records(request)).toEqual(initial);
    await button(phone, "Add bag").click();
    await expect(phone.getByRole("radio")).toHaveCount(0);
    await phone.getByLabel("Roaster").fill("Waypoint");
    await phone.getByLabel("Coffee name").fill("Lighthouse");
    await button(phone, "Save & activate").click();
    await expect(phone.getByText("Lighthouse is active")).toBeVisible();
    expect((await records(request)).visualizer.at(-1)).not.toHaveProperty("image");
    expect(scans).toHaveLength(2);
    expect(errors).toEqual([]);
    await phone.close();
    assertNoAppErrors(browserSignals);
  });
});
