import type { Page } from "@playwright/test";

import { assertNoCriticalOverflow, assertTabletSizing, expect, test } from "./fixtures";
import {
  button,
  dragRuler,
  editText,
  libraryDetail,
  libraryRow,
  openEditor,
  profileOf,
  stepRows,
  tile,
} from "./profile-editor-helpers";

test.use({ timezoneId: "UTC" });

function entry(page: Page, date: string) {
  return page.getByTestId("history-entry").filter({ hasText: date });
}

async function choose(page: Page, title: string, date: string) {
  await libraryRow(page, title).click();
  await button(page, "History").click();
  await entry(page, date).click();
}

function writes(page: Page) {
  const paths: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (request.method() === "PUT" && /^\/api\/v1\/(profiles|workflow)/.test(path))
      paths.push(path);
  });
  return paths;
}

test("@smoke goes back and undoes a loaded profile, keeping every date and the current text", async ({
  app,
  page,
}) => {
  await app.gotoScenario({ route: "/", scenarioId: "workflows-history" });
  await page.locator("nav").last().getByRole("link", { name: "Profiles" }).click();
  const workflow = await app.readWorkflow();
  const before = await app.readProfiles();
  const first = profileOf(before, "house-v1");
  const current = profileOf(before, "house-v2");
  const { title, author, notes } = current.profile;
  const profile = { ...first.profile, title, author, notes };
  const paths = writes(page);
  await choose(page, "House", "2 Sep");
  await button(page, "Going back changes").click();
  await assertTabletSizing(page.getByTestId("history-detail"));
  await assertNoCriticalOverflow(page);
  await button(page, "Go back & use").click();
  await expect(page.getByText("House is back to the version of 2 Sep")).toBeVisible();
  await expect(libraryRow(page, "House")).toHaveAttribute("aria-current", "true");
  await expect(libraryRow(page, "House").locator("+ *")).toContainText("House decaf");
  expect(paths).toEqual([
    "/api/v1/profiles/house-v1",
    "/api/v1/profiles/house-v1/visibility",
    "/api/v1/profiles/house-v2/visibility",
    "/api/v1/workflow",
  ]);
  expect(await app.readWorkflow()).toEqual({ ...workflow, profile });
  const after = await app.readProfiles();
  expect(after).toHaveLength(before.length);
  expect(profileOf(after, first.id)).toEqual({
    ...first,
    profile,
    updatedAt: expect.any(String),
    visibility: "visible",
  });
  expect(profileOf(after, current.id)).toEqual({
    ...current,
    updatedAt: expect.any(String),
    visibility: "hidden",
  });
  await button(page, "History").click();
  await expect(page.getByTestId("history-entry")).toHaveText([
    /12 Oct/,
    /5 Oct/,
    /2 Sep.*Current/i,
  ]);
  await button(page, "Undo").click();
  await expect.poll(() => app.readWorkflow()).toEqual(workflow);
  await expect
    .poll(() => paths.slice(4))
    .toEqual([
      "/api/v1/profiles/house-v2/visibility",
      "/api/v1/profiles/house-v1/visibility",
      "/api/v1/workflow",
    ]);
  const restored = await app.readProfiles();
  expect(profileOf(restored, current.id).visibility).toBe("visible");
  expect(profileOf(restored, first.id).visibility).toBe("hidden");
});

test("shows the replacement for a Retired version and locks the Bundled original", async ({
  app,
  page,
}) => {
  await app.gotoScenario({ route: "/workflows", scenarioId: "workflows-history" });
  const workflow = await app.readWorkflow();
  const paths = writes(page);
  await choose(page, "Gentle mine", "1 May");
  await expect(button(page, "Go back to this version")).toBeDisabled();
  await expect(page.getByText("A Bridge update replaced this version")).toBeVisible();
  await button(page, /Current Bundled version: Gentle and sweet/).click();
  await expect(libraryRow(page, "Gentle and sweet")).toHaveAttribute("aria-current", "true");
  await choose(page, "Blooming", "Bundled original");
  await button(page, "Going back changes").click();
  await expect(page.getByTestId("history-changes")).toContainText(
    "Notes change to the Bundled notes",
  );
  await button(page, "Go back to this version").click();
  await expect(libraryDetail(page).getByText("Bundled", { exact: true })).toBeVisible();
  expect(paths).toEqual([
    "/api/v1/profiles/bundled-blooming/visibility",
    "/api/v1/profiles/blooming-revision/visibility",
  ]);
  expect(await app.readWorkflow()).toEqual(workflow);
  await openEditor(page, "Blooming");
  await expect(button(page, /^Edit title:/)).toBeDisabled();
});

test("opens the matching earlier version from the Save collision", async ({ app, page }) => {
  await app.gotoScenario({ route: "/workflows", scenarioId: "profile-editor" });
  const workflow = await app.readWorkflow();
  await openEditor(page, "Daily");
  await stepRows(page).nth(3).click();
  await tile(page, "Temperature").click();
  await dragRuler(page, -1);
  await button(page, "Save").click();
  await expect(page.getByText("Same as the version from 2 Sep, 08:10")).toBeVisible();
  await button(page, "Go back").click();
  await expect(libraryRow(page, "Daily")).toHaveAttribute("aria-current", "true");
  expect(profileOf(await app.readProfiles(), "daily-v1").visibility).toBe("visible");
  expect(await app.readWorkflow()).toEqual(workflow);
  await choose(page, "Daily", "12 Oct");
  await button(page, "Go to this version").click();
  await expect(libraryRow(page, "Daily")).toHaveAttribute("aria-current", "true");
  expect(profileOf(await app.readProfiles(), "daily-v2").visibility).toBe("visible");
});

test("stops before the swap on a failed text update and retries a failed hide only once", async ({
  app,
  page,
}) => {
  await app.gotoScenario({ route: "/workflows", scenarioId: "workflows-history" });
  const before = await app.readProfiles();
  await choose(page, "House", "2 Sep");
  const paths = writes(page);
  const fail = (path: string) =>
    app.failNext({ method: "PUT", path, status: 500, body: { error: "Failed" } });
  await fail("/api/v1/profiles/house-v1");
  await button(page, "Go back & use").click();
  await expect(page.getByText(/Couldn't copy the title, author and notes/)).toBeVisible();
  expect(paths).toEqual(["/api/v1/profiles/house-v1"]);
  expect(await app.readProfiles()).toEqual(before);
  const hide = "/api/v1/profiles/house-v2/visibility";
  await fail(hide);
  await fail(hide);
  await button(page, "Go back & use").click();
  await expect(page.getByText(/Both versions are now visible/)).toBeVisible();
  expect(paths.filter((p) => p === hide)).toHaveLength(2);
  await expect(button(page, "Undo")).toHaveCount(0);
  const records = await app.readProfiles();
  for (const id of ["house-v1", "house-v2"])
    expect(profileOf(records, id).visibility).toBe("visible");
});

test("asks before replacing a trial and blocks the entire swap during a Shot", async ({
  app,
  page,
}) => {
  await app.gotoScenario({ route: "/workflows", scenarioId: "workflows-history" });
  await button(page, "Edit loaded").click();
  await tile(page, "Temperature").click();
  await button(page, "Increase by 1 °C").click();
  await button(page, "Use for next shot").click();
  await expect(button(page, "Discard changes")).toHaveCount(0);
  await button(page, "Library").click();
  await choose(page, "House", "2 Sep");
  const paths = writes(page);
  await button(page, "Go back & use").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("House has unsaved changes. Going back discards them.");
  await button(page, "Cancel").click();
  await button(page, "Go back & use").click();
  await app.advanceStep();
  await expect(dialog.getByRole("button", { name: "Go back & use" })).toBeDisabled();
  await button(page, "Cancel").click();
  await expect(button(page, "Go back & use")).toBeDisabled();
  await expect(page.getByText("Available when the shot ends")).toBeVisible();
  expect(paths).toEqual([]);
  await button(page, "Profiles · History of House").click();
  await choose(page, "Blooming", "Bundled original");
  await button(page, "Go back to this version").click();
  await expect(libraryDetail(page).getByText("Bundled", { exact: true })).toBeVisible();
  expect(paths).not.toContain("/api/v1/workflow");
});

test("Undo checks live machine state even after leaving History", async ({ app, page }) => {
  await app.gotoScenario({ route: "/workflows", scenarioId: "workflows-history" });
  await choose(page, "House", "2 Sep");
  await button(page, "Go back & use").click();
  await expect(button(page, "Undo")).toBeVisible();
  const paths = writes(page);
  await app.advanceStep();
  await choose(page, "House", "12 Oct");
  await expect(button(page, "Go back & use")).toBeDisabled();
  await button(page, "Undo").click();
  await expect(page.getByText("Available when the shot ends").last()).toBeVisible();
  await expect(button(page, "Undo")).toHaveCount(0);
  expect(paths).toEqual([]);
  expect(profileOf(await app.readProfiles(), "house-v1").visibility).toBe("visible");
});

test("Undo leaves a subsequent save alone and editing branches from the selected version", async ({
  app,
  page,
}) => {
  await app.gotoScenario({ route: "/workflows", scenarioId: "workflows-history" });
  await choose(page, "House", "2 Sep");
  await button(page, "Go back & use").click();
  await expect(button(page, "Undo")).toBeVisible();
  await button(page, "Edit loaded").click();
  await tile(page, "Temperature").click();
  await button(page, "Increase by 1 °C").click();
  await button(page, "Save").click();
  await expect(button(page, "Discard changes")).toHaveCount(0);
  await button(page, "Library").click();
  const saved = await app.readProfiles();
  expect(saved).toContainEqual(
    expect.objectContaining({
      parentId: "house-v1",
      visibility: "visible",
      metadata: { "cockpit.revision": true },
    }),
  );
  const paths = writes(page);
  await button(page, "Undo").click();
  await expect(page.getByText(/The loaded profile changed|The profile changed/)).toBeVisible();
  expect(paths).toEqual([]);
  expect(await app.readProfiles()).toEqual(saved);
  await button(page, "History").click();
  await expect(page.getByTestId("history-entry")).toHaveCount(4);
});

test("links to the visible holder of a Bundled title", async ({ app, page }) => {
  await app.gotoScenario({ route: "/workflows", scenarioId: "workflows-history" });
  await openEditor(page, "Blooming");
  await editText(page, /^Edit title:/, "Morning");
  await button(page, "Save").click();
  await expect(button(page, "Discard changes")).toHaveCount(0);
  await button(page, "Library").click();
  await openEditor(page, "House decaf");
  await editText(page, /^Edit title:/, "Blooming");
  await button(page, "Save").click();
  await expect(button(page, "Discard changes")).toHaveCount(0);
  await button(page, "Library").click();
  await choose(page, "Morning", "Bundled original");
  await expect(button(page, "Go back to this version")).toBeDisabled();
  await button(page, /Another profile is titled Blooming/).click();
  await expect(libraryRow(page, "Blooming")).toHaveAttribute("aria-current", "true");
});

test("Undo restores the operator's own text after returning to a Bundled original", async ({
  app,
  page,
}) => {
  await app.gotoScenario({ route: "/workflows", scenarioId: "workflows-history" });
  await openEditor(page, "Blooming");
  await editText(page, /^Edit title:/, "Morning");
  await button(page, "Save").click();
  await expect(button(page, "Discard changes")).toHaveCount(0);
  await button(page, "Library").click();
  const revision = profileOf(await app.readProfiles(), "blooming-revision");
  const paths = writes(page);
  await choose(page, "Morning", "Bundled original");
  await button(page, "Go back to this version").click();
  await expect(libraryRow(page, "Blooming")).toHaveAttribute("aria-current", "true");
  await button(page, "Undo").click();
  await expect(libraryRow(page, "Morning")).toHaveAttribute("aria-current", "true");
  expect(profileOf(await app.readProfiles(), revision.id).profile).toEqual(revision.profile);
  expect(paths).not.toContain("/api/v1/profiles/blooming-revision");
});

test("blocks Go back & use when the machine stream goes missing", async ({ app, page }) => {
  let disconnect!: () => Promise<void>;
  await page.routeWebSocket("**/ws/v1/machine/snapshot", (ws) => {
    ws.connectToServer();
    disconnect = () => ws.close();
  });
  await app.gotoScenario({ route: "/workflows", scenarioId: "workflows-history" });
  await choose(page, "House", "2 Sep");
  await expect(button(page, "Go back & use")).toBeEnabled();
  await disconnect();
  await expect(button(page, "Go back & use")).toBeDisabled();
  await expect(page.getByText("Available when the shot ends")).toBeVisible();
});
