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
  editor,
  libraryDetail,
  libraryRow,
  messageStrip,
  openEditor,
  profileOf,
  tile,
} from "./profile-editor-helpers";

async function remove(page: Page, action: "Hide" | "Delete") {
  await button(page, "More profile actions").click();
  await button(page, action).click();
}

test("@smoke removes the loaded profile, keeps its Fork and Workflow, and restores by id", async ({
  app,
  browserSignals,
  page,
}, testInfo) => {
  await app.gotoScenario({ route: "/workflows", scenarioId: "workflows-library" });
  const workflow = await app.readWorkflow();
  const before = await app.readProfiles();
  const source = profileOf(before, "house-v2");

  await remove(page, "Delete");
  await expect(page.getByText("Deleted House · still loaded for the next shot")).toBeVisible();
  await expect(libraryRow(page, "House decaf")).toHaveAttribute("aria-current", "true");
  await expect(libraryDetail(page)).toContainText("Copy of House (removed)");
  await expect(page.getByTestId("loaded-profile-strip")).toContainText("Not saved");
  expect(await app.readWorkflow()).toEqual(workflow);
  const after = await app.readProfiles();
  expect(profileOf(after, source.id).visibility).toBe("deleted");
  expect(after.filter((r) => r.id !== source.id)).toEqual(before.filter((r) => r.id !== source.id));

  await button(page, "Edit loaded").click();
  await expect(editor(page)).toContainText("House was removed. Save makes a new profile.");
  await page.reload();
  await button(page, "Library").click();
  await button(page, "Pour-over").click();
  await button(page, "Removed (3)").click();
  await expect(page.getByTestId("library-row")).toHaveCount(3);
  await expect(page.getByTestId("library-row").first()).toContainText("House");
  await expect(libraryDetail(page)).toContainText("Baseline house espresso.");
  await expect(libraryDetail(page).getByLabel("workflow frame monitor")).toBeVisible();
  await expect(button(page, "Use")).toHaveCount(0);
  await assertNoCriticalOverflow(page);
  await assertTabletSizing(page.getByTestId("profile-library"));
  if (testInfo.project.name === "tablet-7-landscape") {
    await expect(page).toHaveScreenshot("removed-profiles.png");
  }

  await button(page, "Restore").click();
  await expect(page.getByText("Restored House")).toBeVisible();
  await expect(button(page, "All")).toHaveAttribute("aria-pressed", "true");
  await expect(libraryRow(page, "House")).toHaveAttribute("aria-current", "true");
  await expect(libraryRow(page, "House decaf")).toContainText("↳");
  await expect(page.getByTestId("loaded-profile-strip")).not.toContainText("Not saved");
  expect(profileOf(await app.readProfiles(), source.id)).toMatchObject(source);
  await button(page, "Undo").click();
  await expect(libraryRow(page, "House")).toHaveCount(0);
  expect(profileOf(await app.readProfiles(), source.id).visibility).toBe("deleted");
  expect(await app.readWorkflow()).toEqual(workflow);
  assertNoAppErrors(browserSignals);
});

test("hides and undoes a Bundled profile during a shot", async ({ app, page, browserSignals }) => {
  await app.gotoScenario({ route: "/workflows", scenarioId: "workflows-busy" });
  await expect(button(page, "Removed (1)")).toHaveCount(0);
  await remove(page, "Hide");
  await expect(page.getByText("Hid House · still loaded for the next shot")).toBeVisible();
  expect(profileOf(await app.readProfiles(), "profile:active").visibility).toBe("hidden");
  await button(page, "Undo").click();
  await expect(libraryRow(page, "House")).toHaveAttribute("aria-current", "true");
  await expect(button(page, "Removed (1)")).toHaveCount(0);
  expect(profileOf(await app.readProfiles(), "profile:active").visibility).toBe("visible");
  assertNoAppErrors(browserSignals);
});

test("keeps waiting edits through removal and reconnection, then saves a Fork after deleting again", async ({
  app,
  page,
  browserSignals,
}) => {
  await app.gotoScenario({ route: "/workflows", scenarioId: "profile-editor" });
  await openEditor(page, "Daily");
  await tile(page, "Temperature").click();
  await dragRuler(page, 2);
  await button(page, "Library").click();
  await remove(page, "Delete");
  await expect(page.getByText("Deleted Daily")).toBeVisible();
  await button(page, "Removed (2)").click();
  await button(page, /^Profiles · Removed/).click();
  const resume = page.getByRole("link", { name: "Daily · Resume" });
  await resume.click();
  await expect(messageStrip(page)).toContainText("Daily was removed. Save makes a new profile.");
  await button(page, "Library").click();
  await button(page, "Removed (2)").click();
  await button(page, "Restore").click();
  await expect(libraryRow(page, "Daily")).toContainText("Draft");
  await resume.click();
  await expect(editor(page)).not.toContainText("was removed");
  await button(page, "Library").click();
  await button(page, "Undo").click();
  await expect(libraryRow(page, "Daily")).toHaveCount(0);
  await resume.click();
  await expect(messageStrip(page)).toContainText("Daily was removed.");
  await button(page, "Save").click();
  await expect(button(page, "Save")).toBeDisabled();
  await expect(messageStrip(page)).toContainText("nothing has changed");
  const records = await app.readProfiles();
  expect(profileOf(records, "daily-v2").visibility).toBe("deleted");
  const fork = records.find((record) => record.parentId === "daily-v2");
  expect(fork?.metadata).toEqual({});
  expect(fork?.profile.steps?.[0]?.temperature).toBe(93);
  assertNoAppErrors(browserSignals);
});

test("restores a deleted Save match without discarding the draft", async ({ app, page }) => {
  await app.gotoScenario({ route: "/workflows", scenarioId: "profile-editor" });
  await openEditor(page, "Daily");
  await tile(page, "Temperature").click();
  await dragRuler(page, 1);
  await button(page, "Save").click();
  await expect(messageStrip(page)).toContainText("Identical to Old daily (deleted)");
  await button(page, "Restore").click();
  await expect(libraryRow(page, "Old daily")).toHaveAttribute("aria-current", "true");
  await expect(libraryRow(page, "Daily")).toContainText("Draft");
  expect(profileOf(await app.readProfiles(), "old-daily").visibility).toBe("visible");
});

for (const status of [400, 404, 500]) {
  test(`refetches and explains a ${status} not-found reply`, async ({ app, page }) => {
    await app.gotoScenario({ route: "/workflows", scenarioId: "workflows-library" });
    const restoring = status === 400;
    const id = restoring ? "old-experiment" : "house-v2";
    const path = `/api/v1/profiles/${id}${restoring ? "/visibility" : ""}`;
    await app.failNext({
      body: { message: `Profile not found: ${id}` },
      method: restoring ? "PUT" : "DELETE",
      path,
      status,
    });
    if (restoring) {
      await button(page, "Removed (2)").click();
      await libraryRow(page, "Old experiment").click();
    } else {
      await button(page, "More profile actions").click();
    }
    const refetched = page.waitForResponse((response) =>
      response.url().endsWith("/profiles?includeHidden=true"),
    );
    await button(page, restoring ? "Restore" : "Delete").click();
    await refetched;
    await expect(
      page.getByText(`${restoring ? "Old experiment" : "House"} was already removed`),
    ).toBeVisible();
  });
}
