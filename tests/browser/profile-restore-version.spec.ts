import type { APIRequestContext, Page } from "@playwright/test";

import {
  assertNoAppErrors,
  assertNoCriticalOverflow,
  assertTabletSizing,
  expect,
  test,
} from "./fixtures";
import { button, libraryDetail, libraryRow, profileOf } from "./profile-editor-helpers";

const scenario = { route: "/workflows", scenarioId: "workflows-history" } as const;
const restore = "Restore this version";

async function removeAndOpen(page: Page, title: string, version: string) {
  await libraryRow(page, title).click();
  await button(page, "More profile actions").click();
  await button(page, "Delete").click();
  await button(page, "Removed (3)").click();
  await expect(libraryRow(page, title)).toHaveAttribute("aria-current", "true");
  await expect(button(page, "Restore")).toBeEnabled();
  await button(page, "History").click();
  await expect(button(page, "Profiles · History of " + title)).toBeVisible();
  await page.getByTestId("history-entry").filter({ hasText: version }).click();
}

async function takeTitle(request: APIRequestContext, title: string) {
  const url = "http://127.0.0.1:18080/api/v1/profiles/long-title";
  const { profile } = await (await request.get(url)).json();
  expect((await request.put(url, { data: { profile: { ...profile, title } } })).ok()).toBe(true);
}

test("@smoke deleting a Revision and restoring the Bundled original preserves Decent's profile", async ({
  app,
  page,
  browserSignals,
}) => {
  await app.gotoScenario(scenario);
  const workflow = await app.readWorkflow();
  const original = profileOf(await app.readProfiles(), "bundled-blooming");
  await removeAndOpen(page, "Blooming", "Bundled original");
  await button(page, "Going back changes").click();
  await expect(page.getByTestId("history-changes")).toContainText(
    "Notes change to the Bundled notes",
  );
  await assertTabletSizing(page.getByTestId("history-detail"));
  await assertNoCriticalOverflow(page);
  await button(page, restore).click();
  await expect(libraryRow(page, "Blooming")).toHaveAttribute("aria-current", "true");
  await expect(libraryDetail(page)).toContainText("Decent's original.");
  await expect(button(page, "Removed (2)")).toBeVisible();
  const records = await app.readProfiles();
  expect(profileOf(records, original.id)).toEqual({
    ...original,
    updatedAt: expect.any(String),
    visibility: "visible",
  });
  expect(profileOf(records, "blooming-revision").visibility).toBe("hidden");
  expect(await app.readWorkflow()).toEqual(workflow);
  assertNoAppErrors(browserSignals);
});

test("restores an earlier recipe with the removed profile's text and a fresh title on collision", async ({
  app,
  page,
  request,
}) => {
  await app.gotoScenario(scenario);
  const workflow = await app.readWorkflow();
  await removeAndOpen(page, "House", "First version");
  await takeTitle(request, "House");
  const before = await app.readProfiles();
  const first = profileOf(before, "house-v1");
  const source = profileOf(before, "house-v2");
  await app.failNext({
    body: { message: "Failed" },
    method: "PUT",
    path: "/api/v1/profiles/house-v1",
    status: 500,
  });
  await button(page, restore).click();
  await expect(page.getByText(/Nothing was restored/)).toBeVisible();
  expect(await app.readProfiles()).toEqual(before);
  await button(page, restore).click();
  await expect(libraryRow(page, "House (restored)")).toHaveAttribute("aria-current", "true");
  const after = await app.readProfiles();
  expect(profileOf(after, first.id)).toEqual({
    ...first,
    profile: {
      ...first.profile,
      title: "House (restored)",
      author: source.profile.author,
      notes: source.profile.notes,
    },
    updatedAt: expect.any(String),
    visibility: "visible",
  });
  expect(profileOf(after, source.id).visibility).toBe("hidden");
  expect(profileOf(after, "long-title").profile.title).toBe("House");
  expect(await app.readWorkflow()).toEqual(workflow);
});

test("a Bundled title clash links the holder and leaves both versions alone", async ({
  app,
  page,
  request,
}) => {
  await app.gotoScenario(scenario);
  await removeAndOpen(page, "Blooming", "Bundled original");
  await takeTitle(request, "Blooming");
  const before = await app.readProfiles();
  await button(page, restore).click();
  await expect(button(page, restore)).toBeDisabled();
  const detail = page.getByTestId("history-detail");
  await expect(detail).toContainText("Another profile is titled Blooming. Rename it first.");
  await detail.getByRole("button", { name: "Blooming", exact: true }).click();
  await expect(libraryRow(page, "Blooming")).toHaveAttribute("aria-current", "true");
  await expect(libraryDetail(page)).toContainText("Yours");
  expect(await app.readProfiles()).toEqual(before);
});

test("a Retired original stays unavailable and links its replacement", async ({ app, page }) => {
  await app.gotoScenario(scenario);
  await removeAndOpen(page, "Gentle mine", "Bundled original");
  const before = await app.readProfiles();
  await expect(button(page, restore)).toBeDisabled();
  await expect(page.getByText("A Bridge update replaced this version")).toBeVisible();
  await button(page, /Current Bundled version: Gentle and sweet/).click();
  await expect(libraryRow(page, "Gentle and sweet")).toHaveAttribute("aria-current", "true");
  expect(await app.readProfiles()).toEqual(before);
});

test("History returns to the removed selection and can restore that same version", async ({
  app,
  page,
}) => {
  await app.gotoScenario(scenario);
  await removeAndOpen(page, "House", "First version");
  await button(page, "Profiles · History of House").click();
  await expect(libraryRow(page, "House")).toHaveAttribute("aria-current", "true");
  await button(page, "History").click();
  await button(page, restore).click();
  await expect(libraryRow(page, "House")).toHaveAttribute("aria-current", "true");
  await expect(button(page, "Removed (2)")).toBeVisible();
  expect(profileOf(await app.readProfiles(), "house-v2").visibility).toBe("visible");
});
