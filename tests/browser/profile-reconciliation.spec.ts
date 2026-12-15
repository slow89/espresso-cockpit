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
  editor,
  editText,
  messageStrip,
  openEditor,
  stepRows,
  tile,
  withStep,
} from "./profile-editor-helpers";

async function nudgeBrewAndResume(page: Page) {
  await button(page, "Brew").click();
  const updated = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/v1/workflow") && response.request().method() === "PUT",
  );
  await button(page, "Increase Brew").click();
  expect((await updated).ok()).toBe(true);
  await page.locator("nav").last().getByRole("link", { name: "Profiles" }).click();
  await page.getByTestId("loaded-profile-strip").getByRole("button", { name: "Resume" }).click();
}

test("@smoke Resume combines Step 3 pressure with the Brew temperature nudge", async ({
  app,
  page,
  browserSignals,
}) => {
  await app.gotoScenario({ route: "/workflows", scenarioId: "workflows-library" });
  await button(page, "Edit loaded").click();
  await stepRows(page).nth(2).click();
  await button(page, "Increase by 0.5 bar").click();
  await expect(tile(page, "Target pressure")).toContainText("9.0bar");
  await nudgeBrewAndResume(page);

  await expect(messageStrip(page)).toHaveText("Updated with changes made outside the editor.");
  await expect(stepRows(page).nth(2)).toHaveAttribute("aria-current", "true");
  await expect(tile(page, "Target pressure")).toContainText("9.0bar");
  await expect(tile(page, "Temperature")).toContainText("94.0°C");
  const nudged = (await app.readWorkflow()).profile!;
  expect(nudged.steps?.[2]).toMatchObject({ pressure: 8.5, temperature: 94 });
  await button(page, "Use for next shot").click();
  await expect(button(page, "Discard changes")).toHaveCount(0);
  expect((await app.readWorkflow()).profile).toEqual(withStep(nudged, 2, { pressure: 9 }));
  assertNoAppErrors(browserSignals);
});

for (const choice of ["Start over from current", "Keep my edits"]) {
  test(`conflicting Brew temperature waits for ${choice}`, async ({
    app,
    page,
    browserSignals,
  }) => {
    await app.gotoScenario({ route: "/workflows", scenarioId: "workflows-library" });
    await button(page, "Edit loaded").click();
    await tile(page, "Temperature").click();
    await button(page, "Decrease by 1 °C").click();
    await nudgeBrewAndResume(page);

    const alert = messageStrip(page).getByRole("alert");
    await expect(alert).toHaveText("House changed since you started editing");
    await expect(button(page, "Save")).toBeDisabled();
    await expect(button(page, "Use for next shot")).toBeDisabled();
    await assertNoCriticalOverflow(page);
    await assertTabletSizing(editor(page));
    const nudged = await app.readWorkflow();
    await button(page, choice).click();
    await expect(alert).toHaveCount(0);
    const keep = choice === "Keep my edits";
    await expect(tile(page, "Temperature")).toContainText(keep ? "91.0°C" : "93.0°C");
    await expect(button(page, "Discard changes")).toHaveCount(keep ? 1 : 0);
    expect(await app.readWorkflow()).toEqual(nudged);
    if (keep) {
      await button(page, "Use for next shot").click();
      await expect(button(page, "Discard changes")).toHaveCount(0);
      expect((await app.readWorkflow()).profile).toEqual(
        withStep(nudged.profile!, 0, { temperature: 91 }),
      );
    }
    assertNoAppErrors(browserSignals);
  });
}

test("an open editor picks up a Revision from another browser on refetch", async ({
  app,
  page,
  browser,
  baseURL,
}) => {
  await page.clock.install();
  await app.gotoScenario({ route: "/workflows", scenarioId: "workflows-library" });
  await openEditor(page, "House decaf");
  await editText(page, /^Edit title:/, "Afternoon");

  const other = await browser.newPage({ baseURL, viewport: page.viewportSize() });
  try {
    await other.goto("/workflows");
    await openEditor(other, "House decaf");
    await tile(other, "Temperature").click();
    await button(other, "Increase by 1 °C").click();
    await button(other, "Save").click();
    await expect(messageStrip(other)).toHaveText("Save: nothing has changed");
  } finally {
    await other.close();
  }

  await page.clock.fastForward(6000);
  await page.evaluate(() => {
    window.dispatchEvent(new Event("offline"));
    window.dispatchEvent(new Event("online"));
  });
  await expect(messageStrip(page)).toHaveText("Updated with changes made outside the editor.");
  await expect(tile(page, "Temperature")).toContainText("93.0°C");
  await expect(button(page, "Edit title: Afternoon")).toBeVisible();
  await button(page, "Save").click();
  await expect(messageStrip(page)).toHaveText("Save: nothing has changed");
  const revisions = (await app.readProfiles()).filter(
    (record) => record.parentId === "house-decaf",
  );
  expect(revisions).toHaveLength(1);
  expect(revisions[0].profile.title).toBe("Afternoon");
  expect(revisions[0].profile.steps?.[0]?.temperature).toBe(93);
});
