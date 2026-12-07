import type { Page } from "@playwright/test";

import { assertNoAppErrors, assertTabletSizing, expect, test } from "./fixtures";
import {
  button,
  dragRuler,
  editor,
  messageStrip,
  openEditor,
  profileOf,
  stepColumns,
  stepRows,
  tile,
} from "./profile-editor-helpers";

const fullModeLine = "The Bridge doesn't run weight exits in Full gateway mode.";

/** One option of a choice toggle, found by the toggle's name. */
function choice(page: Page, group: string, option: string) {
  return editor(page)
    .getByRole("group", { exact: true, name: group })
    .getByRole("button", { exact: true, name: option });
}

function dotOf(page: Page, row: number) {
  return stepRows(page).nth(row).getByTestId("flag-dot");
}

/** How far the panel under the Step chart scrolls. */
function panelOverflow(page: Page) {
  return page
    .getByTestId("editor-panel")
    .evaluate((panel) => panel.scrollHeight - panel.clientHeight);
}

/** The body of the next `POST` to the library, sent by `save`. */
async function sendSave(page: Page) {
  const request = page.waitForRequest(
    (sent) => sent.method() === "POST" && sent.url().endsWith("/api/v1/profiles"),
  );

  await button(page, "Save").click();

  return (await request).postDataJSON() as { profile: Record<string, unknown> };
}

test.describe("Step fields", () => {
  test("@smoke flags stored values that wrap or warn, and saves everything else untouched", async ({
    app,
    browserSignals,
    page,
  }) => {
    await app.gotoScenario({ route: "/workflows", scenarioId: "profile-editor-flags" });
    const source = profileOf(await app.readProfiles(), "imported");

    await openEditor(page, "Imported");

    await expect(dotOf(page, 0)).toHaveAttribute("data-flag", "blocking");
    await expect(dotOf(page, 1)).toHaveAttribute("data-flag", "warning");
    await expect(dotOf(page, 2)).toHaveCount(0);
    await expect(stepColumns(page).nth(0).getByTestId("flag-dot")).toHaveAttribute(
      "data-flag",
      "blocking",
    );
    await expect(button(page, /^Profile settings/).getByTestId("flag-dot")).toHaveAttribute(
      "data-flag",
      "warning",
    );

    await expect(tile(page, "Target pressure")).toContainText("16.0bar");
    await expect(tile(page, "Target pressure")).toContainText("Runs as 0 bar");
    await expect(messageStrip(page)).toHaveText("Save: Soak's target pressure runs as 0 bar");
    await expect(button(page, "Save")).toBeDisabled();

    await expect(tile(page, "Temperature")).toContainText("92.3°C");
    await expect(tile(page, "Temperature")).toContainText("machine 92.5");
    await expect(tile(page, "Exit pressure")).toContainText("0.0bar");
    await expect(tile(page, "Exit pressure")).toContainText("Fires at once");
    await expect(editor(page).getByText(fullModeLine, { exact: true })).toBeVisible();

    await stepRows(page).nth(1).click();

    await expect(tile(page, "Target pressure")).toContainText("Over 12 bar");
    await expect(tile(page, "Weight")).toContainText("1200.0g");
    await expect(tile(page, "Weight")).toContainText("Over 1000 g");
    await expect(choice(page, "Limit", "No limit")).toHaveAttribute("aria-pressed", "true");

    await choice(page, "Limit", "Max flow").click();
    await choice(page, "Exit type", "Flow").click();

    await expect(tile(page, "Max flow")).toContainText("0.1mL/s");
    await expect(tile(page, "Exit flow")).toContainText("0.1mL/s");
    // Every field is on, with notes and a message line, and all four groups fit unscrolled.
    expect(await panelOverflow(page)).toBeLessThanOrEqual(1);
    await assertTabletSizing(editor(page));

    // A limiter that was off as value 0 comes back as stored, and Off omits the exit.
    await choice(page, "Limit", "No limit").click();
    await choice(page, "Exit type", "Off").click();

    await button(page, /^Profile settings/).click();

    await expect(editor(page).getByText("Preinfusion ends past the last Step")).toBeVisible();

    await stepRows(page).nth(0).click();
    await tile(page, "Target pressure").click();
    await dragRuler(page, -1);

    await expect(tile(page, "Target pressure")).toContainText("12.0bar");
    await expect(tile(page, "Target pressure")).not.toContainText("Runs as");
    await expect(dotOf(page, 0)).toHaveAttribute("data-flag", "warning");
    await expect(button(page, "Save")).toBeEnabled();

    const sent = await sendSave(page);

    const steps = source.profile.steps ?? [];
    const { exit: _omitted, ...pour } = steps[1] ?? {};

    expect(sent.profile).toEqual({
      ...source.profile,
      steps: [{ ...steps[0], pressure: 12 }, pour, steps[2]],
    });
    assertNoAppErrors(browserSignals);
  });

  test("edits every Step field, keeping one pair per pump mode", async ({
    app,
    browserSignals,
    page,
  }) => {
    await app.gotoScenario({ route: "/workflows", scenarioId: "profile-editor" });
    const source = profileOf(await app.readProfiles(), "daily-v2");

    await openEditor(page, "Daily");

    await expect(editor(page).getByText(fullModeLine)).toHaveCount(0);

    await stepRows(page).nth(2).click();

    await expect(tile(page, "Max flow")).toContainText("3.5mL/s");
    await expect(tile(page, "Range")).toContainText("0.6mL/s");
    await expect(editor(page).getByText("Runs until a Stop after limit.")).toBeVisible();

    await choice(page, "Exit type", "Flow").click();

    await expect(tile(page, "Exit flow")).toContainText("0.1mL/s");
    await expect(tile(page, "Exit flow")).toHaveAttribute("aria-pressed", "true");
    // Every field is on, and all four groups fit without the panel scrolling.
    await expect(messageStrip(page)).toBeHidden();
    expect(await panelOverflow(page)).toBeLessThanOrEqual(1);
    await assertTabletSizing(editor(page));

    await choice(page, "Pump", "Flow").click();

    await expect(tile(page, "Target flow")).toContainText("2.0mL/s");
    await expect(choice(page, "Limit", "No limit")).toHaveAttribute("aria-pressed", "true");
    await expect(tile(page, "Exit flow")).toContainText("0.1mL/s");

    await tile(page, "Target flow").click();
    await dragRuler(page, 5);
    // What each mode remembers is stored with the draft.
    await page.reload();
    await choice(page, "Pump", "Pressure").click();

    await expect(tile(page, "Target pressure")).toContainText("8.5bar");
    await expect(tile(page, "Max flow")).toContainText("3.5mL/s");

    await choice(page, "Pump", "Flow").click();

    await expect(tile(page, "Target flow")).toContainText("2.5mL/s");

    await choice(page, "Pump", "Pressure").click();
    await choice(page, "Exit type", "Off").click();

    await expect(messageStrip(page)).toHaveText("Save: nothing has changed");

    await stepRows(page).nth(0).click();
    await choice(page, "Exit type", "Off").click();
    await choice(page, "Exit type", "Pressure").click();

    await expect(tile(page, "Exit pressure")).toContainText("3.0bar");

    await choice(page, "Condition", "Under").click();
    await choice(page, "Exit type", "Flow").click();
    await dragRuler(page, -3);

    await expect(tile(page, "Exit flow")).toContainText("0.1mL/s");

    await dragRuler(page, 9);
    await tile(page, "Max time").click();
    await dragRuler(page, 8);

    await expect(tile(page, "Max time")).toContainText("13s");

    await tile(page, "Max volume").click();
    await button(page, "Increase by 10 mL").click();
    await tile(page, "Weight").click();
    await button(page, "Increase by 1 g").click();
    await button(page, "Increase by 1 g").click();
    await choice(page, "Sensor", "Water").click();
    await choice(page, "Transition", "Smooth").click();

    await expect(tile(page, "Max volume")).toContainText("10mL");
    await expect(tile(page, "Weight")).toContainText("2.0g");

    await stepRows(page).nth(1).click();
    await choice(page, "Limit", "Max pressure").click();

    await expect(tile(page, "Max pressure")).toHaveAttribute("aria-pressed", "true");

    await button(page, "Increase by 0.5 bar").click();
    await tile(page, "Range").click();
    await dragRuler(page, 4);

    const sent = await sendSave(page);
    const { exit: _omitted, ...rise } = source.profile.steps?.[2] ?? {};
    const steps = source.profile.steps ?? [];

    expect(sent.profile).toEqual({
      ...source.profile,
      steps: [
        {
          ...steps[0],
          exit: { condition: "under", type: "flow", value: 1 },
          seconds: 13,
          sensor: "water",
          transition: "smooth",
          volume: 10,
          weight: 2,
        },
        { ...steps[1], limiter: { range: 1, value: 0.6 } },
        rise,
        steps[3],
      ],
    });
    assertNoAppErrors(browserSignals);
  });

  test("edits the profile's own settings", async ({ app, browserSignals, page }) => {
    await app.gotoScenario({ route: "/workflows", scenarioId: "profile-editor" });
    const source = profileOf(await app.readProfiles(), "daily-v2");

    await openEditor(page, "Daily");
    await button(page, "Profile settings").click();

    await expect(choice(page, "Beverage type", "Espresso")).toHaveAttribute("aria-pressed", "true");
    await expect(tile(page, "Tank preheat")).toHaveAttribute("aria-pressed", "true");
    await expect(tile(page, "Tank preheat")).toContainText("Off");
    await expect(tile(page, "Stop at volume")).toContainText("Off");
    await expect(editor(page).getByText("Used only without a scale")).toBeVisible();
    await assertTabletSizing(editor(page));

    await dragRuler(page, 40);
    await tile(page, "Stop at volume").click();
    await button(page, "Increase by 10 mL").click();
    await choice(page, "Beverage type", "Manual").click();

    await expect(tile(page, "Tank preheat")).toContainText("40°C");
    await expect(tile(page, "Stop at volume")).toContainText("10mL");

    const sent = await sendSave(page);

    expect(sent.profile).toEqual({
      ...source.profile,
      beverage_type: "manual",
      tank_temperature: 40,
      target_volume: 10,
    });
    assertNoAppErrors(browserSignals);
  });
});
