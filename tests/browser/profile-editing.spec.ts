import { assertNoAppErrors, assertNoCriticalOverflow, expect, test } from "./fixtures";
import {
  button,
  editor,
  editText,
  libraryDetail,
  libraryRow,
  openEditor,
  showProfileSettings,
} from "./profile-editor-helpers";

const warning = "Profile editing needs Bridge 0.8.0 or newer · this one runs 0.7.11";

test("@smoke Bridge 0.7.11 keeps History, Use and Brew available without library writes", async ({
  app,
  browserSignals,
  page,
}) => {
  let infoRequests = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/api/v1/info")) infoRequests++;
  });
  await app.gotoScenario({ route: "/", scenarioId: "workflows-legacy" });
  const before = await app.readProfiles();
  await page
    .getByRole("main")
    .getByRole("link", { name: /profiles$/i })
    .click();
  await expect(page.getByTestId("profiles-header").getByText(warning)).toBeVisible();
  for (const label of ["+ New", "Import", "Edit loaded", "Edit", "Duplicate"]) {
    await expect(button(page, label)).toBeDisabled();
  }
  await button(page, "Yours").click();
  await libraryRow(page, "House").click();
  await button(page, "More profile actions").click();
  await expect(button(page, "Delete")).toBeDisabled();
  await button(page, "History").click();
  await page.getByTestId("history-entry").filter({ hasText: "2 Sep" }).click();
  await expect(button(page, "Go back & use")).toBeDisabled();
  await button(page, "Profiles · History of House").click();
  await button(page, "Removed (2)").click();
  await libraryRow(page, "Old experiment").click();
  await expect(button(page, "Restore")).toBeDisabled();
  await button(page, "History").click();
  await expect(button(page, "Restore this version")).toBeDisabled();
  await button(page, "Profiles · History of Old experiment").click();
  await button(page, /Profiles.*Removed/).click();
  await button(page, "All").click();
  await libraryRow(page, "Londonium").click();
  await button(page, "More profile actions").click();
  await expect(button(page, "Hide")).toBeDisabled();
  await button(page, "Use").click();
  await expect(page.getByTestId("loaded-profile-strip")).toContainText("Londonium");
  expect((await app.readWorkflow()).profile?.title).toBe("Londonium");
  await button(page, "Shot setup").click();
  await expect(page.getByTestId("shot-setup")).toBeVisible();
  await assertNoCriticalOverflow(page);
  await page.locator("nav").last().getByRole("link", { name: "Brew" }).click();
  await app.advanceStep();
  await expect(page.getByRole("img", { name: "espresso telemetry monitor" })).toContainText(
    "Pouring",
  );
  expect(await app.readProfiles()).toEqual(before);
  await page.locator("nav").last().getByRole("link", { name: "Profiles" }).click();
  await expect(page.getByText(warning)).toBeVisible();
  expect(infoRequests).toBe(1);
  assertNoAppErrors(browserSignals);
});

test("@smoke a waiting draft survives a read-only Bridge and resumes at 0.8.0", async ({
  app,
  page,
}) => {
  await app.gotoScenario({ route: "/workflows", scenarioId: "workflows-history" });
  await openEditor(page, "House decaf");
  await showProfileSettings(page);
  await editText(page, "Edit notes", "Keep this draft.");
  await app.loadScenario("workflows-legacy");
  await page.reload();
  await expect(editor(page)).toContainText(warning);
  for (const label of ["Save", "Save as new", "Save & use", "Discard changes"]) {
    await expect(button(page, label)).toBeDisabled();
  }
  await button(page, "Library").click();
  const resume = page.getByRole("link", { name: "House decaf · Resume" });
  await expect(resume).toBeDisabled();
  await libraryRow(page, "House decaf").click();
  await expect(libraryDetail(page).getByRole("button", { name: "Resume" })).toBeDisabled();
  await assertNoCriticalOverflow(page);
  await page.route("**/api/v1/info", (route) => route.fulfill({ json: { version: "0.8.0" } }));
  await page.reload();
  await expect(resume).toBeEnabled();
  await expect(page.getByText(warning)).toHaveCount(0);
  await resume.click();
  await showProfileSettings(page);
  await expect(editor(page)).toContainText("Keep this draft.");
  await expect(button(page, "Save")).toBeEnabled();
  await expect(button(page, "Save as new")).toBeEnabled();
});
