import type { Page } from "@playwright/test";

import {
  assertBottomNavReachable,
  assertNoAppErrors,
  assertNoCriticalOverflow,
  assertTabletSizing,
  expect,
  test,
} from "./fixtures";

// The seeded dates are UTC, and History shows local time.
test.use({ timezoneId: "UTC" });

const screenshotProjects = new Set([
  "tablet-7-landscape",
  "tablet-sm-portrait",
  "tablet-sm-landscape",
]);

function button(page: Page, name: string) {
  return page.getByRole("button", { exact: true, name });
}

function libraryRow(page: Page, title: string) {
  return page.getByTestId("library-row").filter({
    has: page.getByText(title, { exact: true }),
  });
}

function historyList(page: Page) {
  return page.getByTestId("history-list");
}

function historyDetail(page: Page) {
  return page.getByTestId("history-detail");
}

function historyEntry(page: Page, savedAt: string) {
  return page.getByTestId("history-entry").filter({ hasText: savedAt });
}

function changes(page: Page) {
  return page.getByTestId("history-changes").getByRole("listitem");
}

async function gotoProfiles(page: Page) {
  await page.locator("nav").last().getByRole("link", { exact: true, name: "Profiles" }).click();
}

/** Each entry as the operator reads it: when it was saved, its badges, and its summary. */
async function listedEntries(page: Page) {
  const entries = await page.getByTestId("history-entry").allInnerTexts();

  return entries.map((entry) => entry.replace(/\s+/g, " ").trim());
}

/** History reads the library it already has, so nothing should ever ask the Bridge for a lineage. */
function watchLineageRequests(page: Page) {
  const urls: string[] = [];

  page.on("request", (request) => {
    if (request.url().includes("/lineage")) {
      urls.push(request.url());
    }
  });

  return urls;
}

test.describe("profile History", () => {
  test("@smoke swaps the list column for the profile's versions, and survives a trip to Brew", async ({
    app,
    browserSignals,
    page,
  }, testInfo) => {
    const lineageRequests = watchLineageRequests(page);

    await app.gotoScenario({ route: "/workflows", scenarioId: "workflows-history" });
    await expect(page.getByRole("heading", { name: "House" })).toBeVisible();
    await button(page, "History").click();

    await expect(button(page, "Profiles · History of House")).toBeVisible();
    await expect(button(page, "All")).toHaveCount(0);
    await expect(button(page, "Import")).toHaveCount(0);
    expect(await listedEntries(page)).toEqual([
      "12 Oct, 07:40 CURRENT Every Step +1 °C +1 more",
      "5 Oct, 18:20 Added Step 5 Decline",
      "2 Sep, 08:10 First version",
    ]);

    for (const entry of await page.getByTestId("history-entry").all()) {
      expect((await entry.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(52);
    }

    await expect(historyList(page).getByTestId("history-copy")).toHaveText(
      /^↳\s*Copied to House decaf\s*›$/,
    );
    await expect(historyList(page).getByTestId("history-origin")).toHaveText("Created 2 Sep");
    await expect(historyEntry(page, "12 Oct, 07:40")).toHaveAttribute("aria-current", "true");

    await expect(historyDetail(page).getByRole("heading", { name: "House" })).toBeVisible();
    await expect(historyDetail(page).getByText("Current", { exact: true })).toBeVisible();
    await expect(historyDetail(page)).toContainText("Saved 12 Oct, 07:40 · 4 Steps");
    await expect(historyDetail(page).getByLabel("workflow frame monitor")).toBeVisible();
    await expect(button(page, "What this save changed")).toHaveAttribute("aria-pressed", "true");
    await expect(button(page, "Going back changes")).toBeDisabled();
    await expect(changes(page)).toHaveText(["Every Step +1 °C", "Step 3 · target 8 bar → 8.5 bar"]);

    await assertBottomNavReachable(page);
    await assertNoCriticalOverflow(page);
    await assertTabletSizing(historyList(page));
    await assertTabletSizing(historyDetail(page));

    if (screenshotProjects.has(testInfo.project.name)) {
      await expect(page).toHaveScreenshot("profile-history.png");
    }

    await historyEntry(page, "2 Sep, 08:10").click();
    await expect(historyDetail(page)).toContainText("Saved 2 Sep, 08:10 · 4 Steps");
    await expect(historyDetail(page)).toContainText("First version.");
    await button(page, "Going back changes").click();
    await expect(changes(page)).toHaveText(["Every Step −1 °C", "Step 3 · target 8.5 bar → 8 bar"]);

    await page.locator("nav").last().getByRole("link", { exact: true, name: "Brew" }).click();
    await expect(page).toHaveURL(/\/$/);
    await gotoProfiles(page);

    await expect(historyEntry(page, "2 Sep, 08:10")).toHaveAttribute("aria-current", "true");
    await expect(button(page, "Going back changes")).toHaveAttribute("aria-pressed", "true");

    await button(page, "Profiles · History of House").click();

    await expect(historyList(page)).toHaveCount(0);
    await expect(button(page, "All")).toBeVisible();
    await expect(libraryRow(page, "House")).toHaveAttribute("aria-current", "true");
    expect(lineageRequests).toEqual([]);
    assertNoAppErrors(browserSignals);
  });

  test("selects a copy's Fork in the Library", async ({ app, page }) => {
    await app.gotoScenario({ route: "/workflows", scenarioId: "workflows-history" });
    await button(page, "History").click();

    await button(page, "Copied to House decaf").click();

    await expect(historyList(page)).toHaveCount(0);
    await expect(libraryRow(page, "House decaf")).toHaveAttribute("aria-current", "true");
    await expect(page.getByRole("heading", { name: "House decaf" })).toBeVisible();
  });

  test("opens the History a Fork was copied from, at that version", async ({ app, page }) => {
    const lineageRequests = watchLineageRequests(page);

    await app.gotoScenario({ route: "/workflows", scenarioId: "workflows-history" });
    await libraryRow(page, "House decaf").click();
    await button(page, "History").click();

    await expect(button(page, "Profiles · History of House decaf")).toBeVisible();
    expect(await listedEntries(page)).toEqual(["13 Oct, 07:55 CURRENT First version"]);

    await historyList(page).getByTestId("history-origin").click();

    await expect(button(page, "Profiles · History of House")).toBeVisible();
    await expect(historyEntry(page, "2 Sep, 08:10")).toHaveAttribute("aria-current", "true");
    await expect(historyDetail(page)).toContainText("Saved 2 Sep, 08:10 · 4 Steps");
    await expect(historyList(page).getByTestId("history-origin")).toHaveText("Created 2 Sep");

    await button(page, "Profiles · History of House").click();

    await expect(libraryRow(page, "House")).toHaveAttribute("aria-current", "true");
    expect(lineageRequests).toEqual([]);
  });

  test("shows a Retired Bundled original and compares its locked text", async ({
    app,
    browserSignals,
    page,
  }) => {
    await app.gotoScenario({ route: "/workflows", scenarioId: "workflows-history" });
    await libraryRow(page, "Gentle mine").click();
    await button(page, "History").click();

    expect(await listedEntries(page)).toEqual([
      "20 Oct, 09:00 CURRENT Step 3 · max time 20 s → 25 s",
      "1 May, 09:00 BUNDLED RETIRED Bundled original",
    ]);
    await expect(historyList(page).getByTestId("history-origin")).toHaveText(
      "Bundled with the Bridge as Gentle retired copy",
    );
    await expect(historyList(page)).not.toContainText("Gentle and sweet");

    await historyEntry(page, "1 May, 09:00").click();

    await expect(
      historyDetail(page).getByRole("heading", { name: "Gentle retired copy" }),
    ).toBeVisible();
    await expect(historyDetail(page).getByText("Bundled", { exact: true })).toBeVisible();
    await expect(historyDetail(page).getByText("Retired", { exact: true })).toBeVisible();
    await expect(historyDetail(page)).toContainText("Bundled original.");

    await button(page, "Going back changes").click();

    await expect(changes(page)).toHaveText([
      "Title Gentle mine → Gentle retired copy",
      "Notes change to the Bundled notes",
      "Step 3 · max time 25 s → 20 s",
    ]);
    await assertNoCriticalOverflow(page);
    assertNoAppErrors(browserSignals);
  });
});
