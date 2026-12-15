import {
  assertNoAppErrors,
  assertNoCriticalOverflow,
  assertTabletSizing,
  expect,
  test,
} from "./fixtures";
import {
  button,
  libraryDetail,
  libraryRow,
  messageStrip,
  profileOf,
  stepRows,
  tile,
} from "./profile-editor-helpers";

const scenario = { route: "/workflows", scenarioId: "profile-shared-titles" } as const;
const note = "Another profile is titled Londonium. Shots of both are filed under one name.";

test("@smoke marks both Londoniums without writing, links the other and follows Use", async ({
  app,
  page,
  browserSignals,
}) => {
  const writes: string[] = [];
  page.on("request", (request) => {
    if (
      /\/api\/v1\/(profiles|workflow)/.test(request.url()) &&
      !["GET", "OPTIONS"].includes(request.method())
    ) {
      writes.push(request.method());
    }
  });
  await app.gotoScenario(scenario);
  const rows = libraryRow(page, "Londonium");
  const mine = rows.filter({ hasText: "Yours" });
  const bundled = rows.filter({ hasNotText: "Yours" });
  const strip = page.getByTestId("loaded-profile-strip");
  const other = libraryDetail(page).getByRole("button", { name: "Londonium" });
  await expect(rows.filter({ hasText: "Same title" })).toHaveCount(2);
  await expect(bundled).toContainText("Loaded");
  await expect(mine).not.toContainText("Loaded");
  await expect(strip).toContainText("· Bundled");
  await expect(libraryDetail(page)).toContainText(note);
  await assertNoCriticalOverflow(page);
  await assertTabletSizing(page.getByTestId("profile-library"));
  await other.click();
  await expect(mine).toHaveAttribute("aria-current", "true");
  await button(page, "Edit").click();
  await expect(stepRows(page).nth(2)).toContainText("P 8.0 bar");
  await expect(messageStrip(page)).toContainText(note);
  await button(page, "Library").click();
  expect(writes).toEqual([]);
  await button(page, "Use").click();
  await expect(strip).toContainText("· Yours");
  await expect(mine).toContainText("Loaded");
  await expect(bundled).not.toContainText("Loaded");
  await button(page, "Yours").click();
  await other.click();
  await expect(bundled).toHaveAttribute("aria-current", "true");
  await button(page, "Use").click();
  await expect(strip).toContainText("· Bundled");
  expect(writes).toEqual(["PUT", "PUT"]);
  assertNoAppErrors(browserSignals);
});

test("a Brew nudge keeps the Bundled link and protects changes when loading Yours", async ({
  app,
  page,
}) => {
  await app.gotoScenario(scenario);
  await button(page, "Edit loaded").click();
  await button(page, "Brew").click();
  const updated = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/v1/workflow") && response.request().method() === "PUT",
  );
  await button(page, "Increase Brew").click();
  expect((await updated).ok()).toBe(true);
  await page.locator("nav").last().getByRole("link", { name: "Profiles" }).click();
  await expect(page.getByTestId("loaded-profile-strip")).toContainText("· Bundled");
  await expect(libraryDetail(page)).toContainText("Differs from saved");
  await assertTabletSizing(page.getByTestId("profile-library"));
  await libraryRow(page, "Londonium").filter({ hasText: "Yours" }).click();
  await button(page, "Use").click();
  await expect(page.getByRole("dialog")).toContainText("Londonium has unsaved changes");
  await button(page, "Cancel").click();
  await expect(page.getByTestId("loaded-profile-strip")).toContainText("· Bundled");
});

test("Hide and Undo only change the Bundled record's visibility", async ({ app, page }) => {
  await app.gotoScenario(scenario);
  const before = await app.readProfiles();
  const workflow = await app.readWorkflow();
  const rows = libraryRow(page, "Londonium");
  await button(page, "Hide").click();
  await expect(rows).toHaveCount(1);
  await expect(rows).not.toContainText("Same title");
  await expect(page.getByTestId("loaded-profile-strip")).not.toContainText("· Yours");
  expect(profileOf(await app.readProfiles(), "bundled-londonium").visibility).toBe("hidden");
  await button(page, "Undo").click();
  await expect(rows.filter({ hasText: "Same title" })).toHaveCount(2);
  await expect(button(page, "Hide")).toBeVisible();
  expect(profileOf(await app.readProfiles(), "mine")).toEqual(profileOf(before, "mine"));
  expect(await app.readWorkflow()).toEqual(workflow);
});

test("Undo cannot introduce a clash with a new title holder", async ({ app, page }) => {
  await app.gotoScenario(scenario);
  await button(page, "Hide").click();
  await expect(libraryRow(page, "Londonium")).toHaveCount(1);
  const records = await app.readProfiles();
  await page.route("**/api/v1/profiles?*", (route) =>
    route.fulfill({ json: [...records, { ...profileOf(records, "mine"), id: "new-holder" }] }),
  );
  await button(page, "Undo").click();
  await expect(page.getByText("Profiles changed. Check Removed before restoring.")).toBeVisible();
  expect(await app.readProfiles()).toEqual(records);
});

test("Rename guards a waiting draft and opens the title sheet without saving", async ({
  app,
  page,
}) => {
  await app.gotoScenario(scenario);
  const before = await app.readProfiles();
  const workflow = await app.readWorkflow();
  const daily = libraryRow(page, "Daily");
  await daily.first().click();
  await expect(libraryDetail(page)).toContainText("Saved 12 Oct");
  await libraryDetail(page).getByRole("button", { name: "Daily" }).click();
  await expect(libraryDetail(page)).toContainText("Saved 16 Oct");
  await button(page, "Edit").click();
  await tile(page, "Temperature").click();
  await button(page, "Increase by 1 °C").click();
  await button(page, "Library").click();
  await libraryRow(page, "Londonium").filter({ hasText: "Yours" }).click();
  await button(page, "Rename").click();
  await button(page, "Cancel").click();
  await expect(daily.last()).toContainText("Draft");
  await button(page, "Rename").click();
  await button(page, "Discard and open").click();
  const title = page.getByRole("textbox", { name: "Profile title" });
  await expect(title).toHaveValue("Londonium");
  await title.fill("Morning");
  await button(page, "Done").click();
  await expect(page.getByText(note)).toHaveCount(0);
  expect(await app.readProfiles()).toEqual(before);
  await button(page, "Save").click();
  await expect(button(page, "Save")).toBeDisabled();
  await button(page, "Library").click();
  await expect(libraryRow(page, "Morning")).toHaveAttribute("aria-current", "true");
  await expect(libraryRow(page, "Londonium")).not.toContainText("Same title");
  const after = await app.readProfiles();
  expect(profileOf(after, "mine").profile.title).toBe("Morning");
  expect(profileOf(after, "bundled-londonium")).toEqual(profileOf(before, "bundled-londonium"));
  expect(await app.readWorkflow()).toEqual(workflow);
});

test("Save keeps the shared title and supersedes only the linked recipe", async ({ app, page }) => {
  await app.gotoScenario(scenario);
  const mine = profileOf(await app.readProfiles(), "mine");
  await button(page, "Edit loaded").click();
  await expect(messageStrip(page)).toContainText(note);
  await tile(page, "Temperature").click();
  await button(page, "Increase by 1 °C").click();
  await button(page, "Save").click();
  await expect
    .poll(async () => (await app.readWorkflow()).profile?.steps?.[0]?.temperature)
    .toBe(93);
  const after = await app.readProfiles();
  expect(profileOf(after, "mine")).toEqual(mine);
  expect(profileOf(after, "bundled-londonium").visibility).toBe("hidden");
  expect(after.find((record) => record.parentId === "bundled-londonium")).toMatchObject({
    profile: { title: "Londonium" },
    visibility: "visible",
  });
  await expect(messageStrip(page)).toContainText(note);
});
