import type { Page } from "@playwright/test";

import {
  assertNoAppErrors,
  assertNoCriticalOverflow,
  assertTabletSizing,
  expect,
  test,
} from "./fixtures";
import {
  button,
  dragRuler,
  libraryDetail,
  libraryRow,
  messageStrip,
  openEditor,
  profileOf,
  tile,
} from "./profile-editor-helpers";

const scenario = { route: "/workflows", scenarioId: "profile-clashes" } as const;

async function importCode(page: Page, code: string) {
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Share code").fill(code);
  await dialog.getByRole("button", { name: "Import" }).click();
  return dialog;
}

test("@smoke renames before Restore and removes before undoing the rename", async ({
  app,
  browserSignals,
  page,
}) => {
  await app.gotoScenario(scenario);
  const source = profileOf(await app.readProfiles(), "old-daily");
  const writes: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path.includes("/profiles/") && request.method() !== "GET") {
      writes.push(`${request.method()} ${path}`);
    }
  });

  await button(page, "Removed (2)").click();
  await libraryRow(page, "Daily").click();
  await button(page, "Restore").click();
  await expect(page.getByText("Restored as Daily (restored)")).toBeVisible();
  await expect(libraryRow(page, "Daily (restored)")).toHaveAttribute("aria-current", "true");
  expect(profileOf(await app.readProfiles(), source.id)).toMatchObject({
    ...source,
    profile: { ...source.profile, title: "Daily (restored)" },
    visibility: "visible",
  });
  await button(page, "Undo").click();
  await expect(libraryRow(page, "Daily (restored)")).toHaveCount(0);
  expect(profileOf(await app.readProfiles(), source.id)).toMatchObject(source);
  expect(writes).toEqual([
    "PUT /api/v1/profiles/old-daily",
    "PUT /api/v1/profiles/old-daily/visibility",
    "DELETE /api/v1/profiles/old-daily",
    "PUT /api/v1/profiles/old-daily",
  ]);
  assertNoAppErrors(browserSignals);
});

test("a Bundled Restore links the visible holder and writes nothing", async ({ app, page }) => {
  await app.gotoScenario(scenario);
  const before = await app.readProfiles();
  await button(page, "Removed (2)").click();
  await libraryRow(page, "House").click();
  await expect(button(page, "Restore")).toBeDisabled();
  await expect(libraryDetail(page)).toContainText(
    "Another profile is titled House. Rename it first.",
  );
  await assertTabletSizing(libraryDetail(page));
  await assertNoCriticalOverflow(page);
  await libraryDetail(page).getByRole("button", { name: "House" }).click();
  await expect(libraryRow(page, "House")).toHaveAttribute("aria-current", "true");
  await expect(libraryDetail(page)).toContainText("Yours");
  expect(await app.readProfiles()).toEqual(before);
});

test("a failed title PUT leaves the record removed", async ({ app, page }) => {
  await app.gotoScenario(scenario);
  const before = await app.readProfiles();
  await app.failNext({
    body: { message: "Write failed" },
    method: "PUT",
    path: "/api/v1/profiles/old-daily",
    status: 500,
  });
  await button(page, "Removed (2)").click();
  await libraryRow(page, "Daily").click();
  await button(page, "Restore").click();
  await expect(page.getByText("Couldn't rename Daily. Nothing was restored.")).toBeVisible();
  expect(await app.readProfiles()).toEqual(before);
});

test("a Save collision uses the same Restore and keeps the draft", async ({ app, page }) => {
  await app.gotoScenario(scenario);
  await openEditor(page, "Daily");
  await tile(page, "Temperature").click();
  await dragRuler(page, 1);
  await button(page, "Save").click();
  await expect(messageStrip(page)).toContainText("Identical to Daily (deleted)");
  await button(page, "Restore").click();
  await expect(libraryRow(page, "Daily (restored)")).toHaveAttribute("aria-current", "true");
  await expect(libraryRow(page, "Daily")).toContainText("Draft");
});

test("@smoke a new import is renamed once, then importing the same code is a no-op", async ({
  app,
  browserSignals,
  page,
}) => {
  await app.gotoScenario(scenario);
  const workflow = await app.readWorkflow();
  const before = await app.readProfiles();
  await button(page, "Import").click();
  const dialog = await importCode(page, "DAY1");
  await expect(dialog).toContainText("Imported as Daily (imported)");
  await expect(button(page, "Undo")).toHaveCount(0);
  const after = await app.readProfiles();
  expect(after).toHaveLength(before.length + 1);
  expect(after.at(-1)?.profile.title).toBe("Daily (imported)");
  await importCode(page, "DAY1");
  await expect(dialog).toContainText("Already in your library as Daily (imported)");
  await expect(dialog.getByRole("button", { name: "Restore" })).toHaveCount(0);
  expect(await app.readProfiles()).toEqual(after);
  expect(await app.readWorkflow()).toEqual(workflow);
  assertNoAppErrors(browserSignals);
});

test("a removed match names the stored record and offers Restore", async ({ app, page }) => {
  await app.gotoScenario(scenario);
  const before = await app.readProfiles();
  const workflow = await app.readWorkflow();
  await button(page, "Import").click();
  const dialog = await importCode(page, "OLD1");
  await expect(dialog).toContainText("Already in your library as Daily (removed)");
  await assertTabletSizing(dialog);
  expect(await app.readProfiles()).toEqual(before);
  await dialog.getByRole("button", { name: "Restore" }).click();
  await expect(dialog).toBeHidden();
  await expect(libraryRow(page, "Daily (restored)")).toHaveAttribute("aria-current", "true");
  expect(await app.readWorkflow()).toEqual(workflow);
});

test("a failed rename leaves the new import in place and explains the clash", async ({
  app,
  page,
}) => {
  await app.gotoScenario(scenario);
  const before = await app.readProfiles();
  await page.route("**/api/v1/profiles/*", (route) =>
    route.request().method() === "PUT" ? route.fulfill({ status: 500 }) : route.continue(),
  );
  await button(page, "Import").click();
  const dialog = await importCode(page, "DAY1");
  await expect(dialog).toContainText("Imported Daily. Another profile has this title.");
  expect(await app.readProfiles()).toHaveLength(before.length + 1);
});

test("existing and hidden Bundled matches use their stored titles without writes", async ({
  app,
  page,
}) => {
  await app.gotoScenario(scenario);
  const before = await app.readProfiles();
  await button(page, "Import").click();
  const dialog = await importCode(page, "SAME");
  await expect(dialog.getByRole("status")).toHaveText("Already in your library as Daily");
  await importCode(page, "HOME");
  await expect(dialog.getByRole("status")).toHaveText("Already in your library as House (removed)");
  await expect(dialog.getByRole("button", { name: "Restore" })).toBeDisabled();
  await assertTabletSizing(dialog);
  await dialog.getByRole("button", { name: "House" }).click();
  await expect(dialog).toBeHidden();
  await expect(libraryRow(page, "House")).toHaveAttribute("aria-current", "true");
  expect(await app.readProfiles()).toEqual(before);
});

test("an import can take a removed profile's title without a suffix", async ({ app, page }) => {
  await app.gotoScenario(scenario);
  await libraryRow(page, "Daily").click();
  await button(page, "More profile actions").click();
  await button(page, "Delete").click();
  await expect(libraryRow(page, "Daily")).toHaveCount(0);
  await button(page, "Import").click();
  const dialog = await importCode(page, "DAY1");
  await expect(dialog.getByRole("status")).toHaveText("Imported Daily.");
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(libraryRow(page, "Daily")).toHaveCount(1);
});
