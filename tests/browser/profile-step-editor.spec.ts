import type { Page } from "@playwright/test";

import { REVISION_MARKER_KEY } from "../../src/lib/profile-library";
import type { ProfileRecord, WorkflowProfile } from "../../src/rest/types";
import {
  assertNoAppErrors,
  assertNoCriticalOverflow,
  assertTabletSizing,
  expect,
  test,
} from "./fixtures";

// The seeded dates are UTC, and the collision message shows local time.
test.use({ timezoneId: "UTC" });

const fakeBridge = "http://127.0.0.1:18080";
const tickPx = 14;
const screenshotProjects = new Set([
  "tablet-7-landscape",
  "tablet-sm-portrait",
  "tablet-sm-landscape",
]);
const bothVisibleMessage =
  "Saved, but the earlier version couldn't be hidden. Both versions are now visible.";

function libraryRow(page: Page, title: string) {
  return page.getByTestId("library-row").filter({
    has: page.getByText(title, { exact: true }),
  });
}

function editor(page: Page) {
  return page.getByTestId("profile-editor");
}

function messageStrip(page: Page) {
  return page.getByTestId("editor-message-strip");
}

function button(page: Page, name: string | RegExp) {
  return page.getByRole("button", { exact: typeof name === "string", name });
}

function stepRows(page: Page) {
  return page.getByTestId("step-row");
}

function stepColumns(page: Page) {
  return page.getByTestId("step-chart").getByRole("button");
}

function stepHeading(page: Page) {
  return editor(page).getByRole("button", { name: /^Step \d+ of \d+ ·/ });
}

function tile(page: Page, label: string) {
  return editor(page).getByRole("button", { name: new RegExp(`^${label}`) });
}

function rulerValue(page: Page) {
  return page.getByTestId("ruler-value");
}

async function openEditor(page: Page, title: string) {
  await libraryRow(page, title).click();
  await page
    .getByTestId("library-detail")
    .getByRole("button", { exact: true, name: "Edit" })
    .click();
  await expect(page).toHaveURL(/\/workflows\/edit$/);
}

/** Drags the ruler's rail by whole ticks. Dragging left raises the value. */
async function dragRuler(page: Page, ticksUp: number) {
  const box = await page.getByTestId("ruler-rail").boundingBox();

  if (!box) {
    throw new Error("The ruler isn't showing");
  }

  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - ticksUp * tickPx, y, { steps: Math.abs(ticksUp) * 2 + 1 });
  await page.mouse.up();
}

function profileOf(records: ProfileRecord[], id: string) {
  const record = records.find((entry) => entry.id === id);

  if (!record) {
    throw new Error(`The fake Bridge holds no ${id}`);
  }

  return record;
}

function withStep(profile: WorkflowProfile, index: number, patch: Record<string, unknown>) {
  return {
    ...profile,
    steps: profile.steps?.map((step, position) =>
      position === index ? { ...step, ...patch } : step,
    ),
  };
}

/** Every `PUT …/visibility` the page sends. */
function watchVisibilityWrites(page: Page) {
  const urls: string[] = [];

  page.on("request", (request) => {
    if (request.method() === "PUT" && request.url().endsWith("/visibility")) {
      urls.push(decodeURIComponent(new URL(request.url()).pathname));
    }
  });

  return urls;
}

test.describe("Step editor", () => {
  test("@smoke changes a Step with the ruler and saves a Profile Revision", async ({
    app,
    browserSignals,
    page,
  }, testInfo) => {
    await app.gotoScenario({ route: "/workflows", scenarioId: "profile-editor" });
    const before = await app.readProfiles();
    const source = profileOf(before, "daily-v2");

    await openEditor(page, "Daily");

    await expect(button(page, "Profile settings")).toBeVisible();
    await expect(stepRows(page)).toHaveText([
      /^1\s*Fill\s*F 4\.0 mL\/s$/,
      /^2\s*Bloom\s*F 0\.0 mL\/s$/,
      /^3\s*Rise\s*P 8\.5 bar$/,
      /^4\s*Decline\s*P 5\.5 bar$/,
    ]);
    await expect(stepRows(page).first()).toHaveAttribute("aria-current", "true");
    await expect(stepHeading(page)).toHaveText("Step 1 of 4 · Fill");
    await expect(stepColumns(page)).toHaveCount(4);
    await expect(tile(page, "Target flow")).toHaveAttribute("aria-pressed", "true");
    await assertTabletSizing(editor(page));
    await assertNoCriticalOverflow(page);

    if (screenshotProjects.has(testInfo.project.name)) {
      await expect(page).toHaveScreenshot("profile-step-editor.png");
    }

    await stepColumns(page).nth(2).click();

    await expect(stepHeading(page)).toHaveText("Step 3 of 4 · Rise");
    await expect(stepRows(page).nth(2)).toHaveAttribute("aria-current", "true");
    await expect(stepRows(page).first()).not.toHaveAttribute("aria-current", "true");

    await tile(page, "Temperature").click();

    await expect(tile(page, "Temperature")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("ruler")).toContainText("Rise · Temperature");

    await tile(page, "Target pressure").click();
    await dragRuler(page, 6);

    await expect(tile(page, "Target pressure")).toContainText("9.1bar");
    await expect(tile(page, "Target pressure")).toContainText("machine 9.125");
    await expect(rulerValue(page)).toContainText("machine 9.125");
    await expect(page.getByTestId("step-caption").nth(2)).toHaveText("P9.1 6s");
    await expect(stepRows(page).nth(2)).toContainText("P 9.1 bar");
    await expect(editor(page).getByText("Draft", { exact: true })).toBeVisible();
    await expect(page.getByRole("textbox")).toHaveCount(0);

    const postRequest = page.waitForRequest(
      (request) => request.method() === "POST" && request.url().endsWith("/api/v1/profiles"),
    );

    await button(page, "Save").click();

    const sent = (await postRequest).postDataJSON() as Record<string, unknown>;
    const expectedProfile = withStep(source.profile, 2, { pressure: 9.1 });

    expect(sent).toEqual({
      metadata: { [REVISION_MARKER_KEY]: true },
      parentId: "daily-v2",
      profile: expectedProfile,
    });

    await expect(messageStrip(page)).toHaveText("Save: nothing has changed");
    await expect(editor(page).getByText("Draft", { exact: true })).toHaveCount(0);
    await expect(page).toHaveURL(/\/workflows\/edit$/);
    await expect(stepHeading(page)).toHaveText("Step 3 of 4 · Rise");

    const after = await app.readProfiles();
    const created = after.filter((record) => !before.some((entry) => entry.id === record.id));

    expect(created).toEqual([
      expect.objectContaining({
        isDefault: false,
        metadata: { [REVISION_MARKER_KEY]: true },
        parentId: "daily-v2",
        profile: expectedProfile,
        visibility: "visible",
      }),
    ]);
    expect(profileOf(after, "daily-v2").visibility).toBe("hidden");

    await button(page, "Library").click();

    await expect(libraryRow(page, "Daily")).toHaveCount(1);
    await expect(libraryRow(page, "Daily")).toHaveAttribute("aria-current", "true");
    assertNoAppErrors(browserSignals);
  });

  test("saves a Bundled Profile as a Revision that takes its place", async ({
    app,
    browserSignals,
    page,
  }) => {
    await app.gotoScenario({ route: "/workflows", scenarioId: "profile-editor" });
    const before = await app.readProfiles();

    await openEditor(page, "Londonium");

    await expect(editor(page).getByText("Bundled", { exact: true })).toBeVisible();
    await expect(editor(page).getByRole("button", { name: /^Edit title: / })).toBeDisabled();

    await tile(page, "Temperature").click();
    await button(page, "Increase by 1 °C").click();

    await expect(tile(page, "Temperature")).toContainText("93.0°C");
    await expect(editor(page).getByRole("button", { name: /^Edit title: / })).toBeEnabled();
    await expect(messageStrip(page)).toBeHidden();

    await button(page, "Profile settings").click();
    await button(page, "Edit notes").click();
    await page.getByRole("dialog").getByRole("textbox").fill("Mine now.");
    await page.getByRole("dialog").getByRole("button", { name: "Done" }).click();
    await button(page, "Save").click();

    await expect(messageStrip(page)).toHaveText("Save: nothing has changed");
    await expect(editor(page).getByText("Bundled", { exact: true })).toHaveCount(0);

    const after = await app.readProfiles();
    const created = after.filter((record) => !before.some((entry) => entry.id === record.id));
    const bundled = profileOf(before, "bundled-londonium");

    expect(created).toEqual([
      expect.objectContaining({
        isDefault: false,
        metadata: { [REVISION_MARKER_KEY]: true },
        parentId: "bundled-londonium",
        profile: { ...withStep(bundled.profile, 0, { temperature: 93 }), notes: "Mine now." },
        visibility: "visible",
      }),
    ]);
    expect(profileOf(after, "bundled-londonium")).toEqual({
      ...bundled,
      updatedAt: expect.any(String),
      visibility: "hidden",
    });

    await button(page, "Library").click();

    await expect(libraryRow(page, "Londonium")).toHaveCount(1);
    await expect(page.getByTestId("library-detail")).toContainText("Revised from Bundled");
    await expect(page.getByTestId("library-detail")).toContainText("Mine now.");
    assertNoAppErrors(browserSignals);
  });

  const collisions = [
    {
      change: async (page: Page) => {
        await stepRows(page).nth(2).click();
        await button(page, "Increase by 0.5 bar").click();
      },
      message: "Identical to Ristretto",
      name: "a visible profile",
    },
    {
      change: async (page: Page) => {
        await stepRows(page).nth(3).click();
        await tile(page, "Temperature").click();
        await dragRuler(page, -1);
      },
      message: "Same as the version from 2 Sep, 08:10",
      name: "an earlier version",
    },
    {
      change: async (page: Page) => {
        await tile(page, "Temperature").click();
        await dragRuler(page, 1);
      },
      message: "Identical to Old daily (deleted)",
      name: "a deleted profile",
    },
  ];

  for (const collision of collisions) {
    test(`keeps the draft open when Save lands on ${collision.name}`, async ({
      app,
      browserSignals,
      page,
    }) => {
      await app.gotoScenario({ route: "/workflows", scenarioId: "profile-editor" });
      const before = await app.readProfiles();
      const visibilityWrites = watchVisibilityWrites(page);

      await openEditor(page, "Daily");
      await collision.change(page);
      await button(page, "Save").click();

      await expect(messageStrip(page)).toContainText(collision.message);
      await expect(editor(page).getByText("Draft", { exact: true })).toBeVisible();
      await expect(button(page, "Save")).toBeEnabled();
      expect(await app.readProfiles()).toEqual(before);
      expect(visibilityWrites).toEqual([]);
      assertNoAppErrors(browserSignals);
    });
  }

  test("opens the visible profile a Save matched", async ({ app, page }) => {
    await app.gotoScenario({ route: "/workflows", scenarioId: "profile-editor" });

    await openEditor(page, "Daily");
    await stepRows(page).nth(2).click();
    await button(page, "Increase by 0.5 bar").click();
    await button(page, "Save").click();
    await messageStrip(page).getByRole("button", { name: "Open" }).click();

    await expect(page).toHaveURL(/\/workflows$/);
    await expect(libraryRow(page, "Ristretto")).toHaveAttribute("aria-current", "true");
    await expect(page.getByRole("heading", { name: "Ristretto" })).toBeVisible();
  });

  test("retries a failed hide once, then says both versions are visible", async ({
    app,
    browserSignals,
    page,
  }) => {
    await app.gotoScenario({ route: "/workflows", scenarioId: "profile-editor" });
    const visibilityWrites = watchVisibilityWrites(page);
    const hideFault = {
      body: { error: "Invalid request", message: "Invalid argument(s): Database is locked" },
      method: "PUT",
      path: "/api/v1/profiles/daily-v2/visibility",
      status: 400,
    };

    await openEditor(page, "Daily");
    await stepRows(page).nth(2).click();
    await dragRuler(page, 6);
    await app.failNext(hideFault);
    await app.failNext(hideFault);
    await button(page, "Save").click();

    await expect(messageStrip(page)).toContainText(bothVisibleMessage);
    await expect(messageStrip(page)).toContainText("Save: nothing has changed");
    expect(visibilityWrites).toEqual([
      "/api/v1/profiles/daily-v2/visibility",
      "/api/v1/profiles/daily-v2/visibility",
    ]);

    const after = await app.readProfiles();

    expect(after.filter((record) => record.profile.title === "Daily")).toEqual([
      expect.objectContaining({ id: "daily-v1", visibility: "hidden" }),
      expect.objectContaining({ id: "daily-v2", visibility: "visible" }),
      expect.objectContaining({ parentId: "daily-v2", visibility: "visible" }),
    ]);

    await button(page, "Library").click();

    await expect(libraryRow(page, "Daily")).toHaveCount(2);
    assertNoAppErrors(browserSignals, {
      allowedMessages: ["status of 400"],
      allowedStatusPaths: ["/visibility"],
    });
  });

  test("hides the source on the retry when only the first hide fails", async ({
    app,
    browserSignals,
    page,
  }) => {
    await app.gotoScenario({ route: "/workflows", scenarioId: "profile-editor" });

    await openEditor(page, "Daily");
    await stepRows(page).nth(2).click();
    await dragRuler(page, 6);
    await app.failNext({
      body: { error: "Injected failure" },
      method: "PUT",
      path: "/api/v1/profiles/daily-v2/visibility",
      status: 500,
    });
    await button(page, "Save").click();

    await expect(messageStrip(page)).toHaveText("Save: nothing has changed");
    expect(profileOf(await app.readProfiles(), "daily-v2").visibility).toBe("hidden");
    assertNoAppErrors(browserSignals, {
      allowedMessages: ["status of 500"],
      allowedStatusPaths: ["/visibility"],
    });
  });

  test("the ruler changes a value, clamps it at the limit, and repeats while held", async ({
    app,
    page,
  }) => {
    await app.gotoScenario({ route: "/workflows", scenarioId: "profile-editor" });

    await openEditor(page, "Daily");
    await stepRows(page).nth(2).click();

    await expect(rulerValue(page)).toHaveText(/^8\.5\s*bar/);

    await button(page, "Decrease by 0.5 bar").click();

    await expect(rulerValue(page)).toHaveText(/^8\.0\s*bar/);

    await dragRuler(page, -3);

    await expect(rulerValue(page)).toHaveText(/^7\.7\s*bar/);

    const increase = await button(page, "Increase by 0.5 bar").boundingBox();

    if (!increase) {
      throw new Error("The ruler's + end isn't showing");
    }

    await page.mouse.move(increase.x + increase.width / 2, increase.y + increase.height / 2);
    await page.mouse.down();

    await expect(rulerValue(page)).toHaveText(/^12\.0\s*bar/, { timeout: 5000 });
    await expect(button(page, "Increase by 0.5 bar")).toBeDisabled();

    await page.mouse.up();
    await dragRuler(page, 10);

    await expect(rulerValue(page)).toHaveText(/^12\.0\s*bar/);
    await expect(tile(page, "Target pressure")).toContainText("12.0bar");
    await expect(page.getByTestId("ruler-rail").getByText("13", { exact: true })).toHaveClass(
      /text-muted-foreground\/35/,
    );

    for (let drag = 0; drag < 6; drag += 1) {
      await dragRuler(page, -25);
    }

    await expect(rulerValue(page)).toHaveText(/^0\.0\s*bar/);
    await expect(button(page, "Decrease by 0.5 bar")).toBeDisabled();
    await expect(page.getByRole("textbox")).toHaveCount(0);
  });

  test("lands on the Step the operator left, after a reload and on Resume", async ({
    app,
    page,
  }) => {
    await app.gotoScenario({ route: "/workflows", scenarioId: "profile-editor" });

    await openEditor(page, "Daily");
    await stepRows(page).nth(3).click();
    await tile(page, "Temperature").click();
    await dragRuler(page, 2);
    await page.reload();

    await expect(stepHeading(page)).toHaveText("Step 4 of 4 · Decline");
    await expect(stepRows(page).nth(3)).toHaveAttribute("aria-current", "true");
    await expect(stepColumns(page).nth(3)).toHaveAttribute("aria-pressed", "true");
    await expect(tile(page, "Temperature")).toContainText("93.5°C");

    await button(page, "Library").click();
    await openEditor(page, "Daily");

    await expect(stepHeading(page)).toHaveText("Step 4 of 4 · Decline");
  });

  test("fits twenty Steps, and shows a blank name as Step N without writing it", async ({
    app,
    browserSignals,
    page,
  }) => {
    await app.gotoScenario({ route: "/workflows", scenarioId: "profile-editor" });

    await openEditor(page, "Twenty steps");

    await expect(stepRows(page)).toHaveCount(20);
    await expect(stepRows(page).nth(19)).toContainText("Step 20");
    await expect(stepHeading(page)).toHaveText("Step 1 of 20 · Step 1");
    await assertTabletSizing(editor(page));
    await assertNoCriticalOverflow(page);

    const columnWidths = await stepColumns(page).evaluateAll((columns) =>
      columns.map((column) => column.getBoundingClientRect().width),
    );

    expect(columnWidths).toHaveLength(20);
    expect(Math.min(...columnWidths)).toBeGreaterThanOrEqual(44);
    // At 1024×600 the list scrolls, so the last row starts out of view.
    if (
      await page.getByTestId("step-list").evaluate((list) => list.scrollHeight > list.clientHeight)
    ) {
      await expect(stepRows(page).nth(19)).not.toBeInViewport();
    }

    await stepColumns(page).nth(19).click();

    await expect(stepHeading(page)).toHaveText("Step 20 of 20 · Step 20");
    await expect(stepRows(page).nth(19)).toBeInViewport();
    await expect(stepRows(page).nth(19)).toHaveAttribute("aria-current", "true");

    await stepHeading(page).click();

    const sheet = page.getByRole("dialog");

    await expect(sheet.getByRole("textbox")).toHaveValue("");
    await expect(sheet.getByRole("textbox")).toHaveAttribute("placeholder", "Step 20");

    await sheet.getByRole("button", { name: "Done" }).click();

    await expect(messageStrip(page)).toHaveText("Save: nothing has changed");

    await stepHeading(page).click();
    await sheet.getByRole("textbox").fill("  Last  ");
    await sheet.getByRole("button", { name: "Done" }).click();

    await expect(stepRows(page).nth(19)).toContainText("Last");
    await expect(stepHeading(page)).toHaveText("Step 20 of 20 · Last");
    await expect(editor(page).getByText("Draft", { exact: true })).toBeVisible();

    await stepHeading(page).click();
    await sheet.getByRole("textbox").fill("");
    await sheet.getByRole("button", { name: "Done" }).click();

    await expect(stepHeading(page)).toHaveText("Step 20 of 20 · Step 20");
    await expect(messageStrip(page)).toHaveText("Save: nothing has changed");
    assertNoAppErrors(browserSignals);
  });

  test("the fake Bridge dedups a POST onto any record with the same content", async ({
    app,
    request,
  }) => {
    await app.loadScenario("profile-editor");
    const before = await app.readProfiles();
    const post = async (id: string, overrides: Record<string, unknown>) => {
      const response = await request.post(`${fakeBridge}/api/v1/profiles`, {
        data: {
          metadata: { [REVISION_MARKER_KEY]: true },
          parentId: "ristretto",
          profile: { ...profileOf(before, id).profile, title: "A new title" },
          ...overrides,
        },
      });

      expect(response.status()).toBe(201);

      return (await response.json()) as ProfileRecord;
    };

    for (const id of ["bundled-londonium", "old-daily", "daily-v1"]) {
      expect(await post(id, {})).toEqual(profileOf(before, id));
    }

    const created = await post("daily-v2", {
      profile: withStep(profileOf(before, "daily-v2").profile, 0, { name: "Prefill" }),
    });

    expect(created).toMatchObject({
      id: expect.stringMatching(/^profile:[0-9a-f]{20}$/),
      parentId: "ristretto",
      visibility: "visible",
    });
    expect(await app.readProfiles()).toHaveLength(before.length + 1);
  });
});
