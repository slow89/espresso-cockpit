import type { Page } from "@playwright/test";

import { REVISION_MARKER_KEY } from "../../src/lib/profile-library";
import { assertNoAppErrors, assertTabletSizing, expect, test } from "./fixtures";
import {
  button,
  editor,
  messageStrip,
  openEditor,
  profileOf,
  showProfileSettings,
  stepColumns,
  stepHeading,
  stepRows,
  tile,
} from "./profile-editor-helpers";

type Phase = "Preinfusion" | "Pour";
type Box = { height: number; width: number; x: number; y: number };

const divider = "Preinfusion | Pour";
const toolbarButtons = [
  "Add Step after",
  "Duplicate Step",
  "Move Step up",
  "Move Step down",
  "Delete Step",
];

/** The Step list's rows and its divider, top to bottom. */
function listItems(page: Page) {
  return page.getByTestId("step-list").locator(":scope > *");
}

/** Each chart column by its name, with the side of the divider it's on. */
async function expectChart(page: Page, columns: Array<[string, Phase]>) {
  await expect(stepColumns(page)).toHaveCount(columns.length);

  for (const [index, [name, phase]] of columns.entries()) {
    await expect(stepColumns(page).nth(index)).toHaveAccessibleName(
      `Select Step ${index + 1}: ${name} · ${phase}`,
    );
  }
}

function deleteToast(page: Page) {
  return page.locator("[data-sonner-toast]");
}

/** Waits for the toast to settle, since it slides in, then checks it covers none of `targets`. */
async function expectToastClear(page: Page, targets: Array<string | RegExp>) {
  for (const target of targets) {
    await expect
      .poll(
        async () => {
          const [toastBox, targetBox] = await Promise.all([
            deleteToast(page).boundingBox(),
            button(page, target).boundingBox(),
          ]);

          return Boolean(toastBox && targetBox && overlaps(toastBox, targetBox));
        },
        `the toast covers ${String(target)}`,
      )
      .toBe(false);
  }
}

function overlaps(a: Box, b: Box) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

test.describe("Step structure", () => {
  test("@smoke adds, duplicates, and moves Steps, with the chart following, and saves a Profile Revision", async ({
    app,
    browserSignals,
    page,
  }) => {
    await app.gotoScenario({ route: "/workflows", scenarioId: "profile-editor" });
    const before = await app.readProfiles();
    const source = profileOf(before, "daily-v2").profile;
    const [fill, bloom, rise, decline] = source.steps ?? [];

    await openEditor(page, "Daily");

    await expect(listItems(page)).toHaveText([
      /^1\s*Fill/,
      /^2\s*Bloom/,
      divider,
      /^3\s*Rise/,
      /^4\s*Decline/,
    ]);
    await expect(button(page, "Move Step up")).toBeDisabled();

    await button(page, "Add Step after").click();

    await expect(stepHeading(page)).toHaveText("Step 2 of 5 · Step 2");
    await expect(stepRows(page).nth(1)).toHaveAttribute("aria-current", "true");
    await expect(stepRows(page).nth(1)).toHaveText(/^2\s*Step 2\s*F 4\.0 mL\/s$/);
    await expect(tile(page, "Max time")).toContainText("10.0s");
    await expectChart(page, [
      ["Fill", "Preinfusion"],
      ["Step 2", "Preinfusion"],
      ["Bloom", "Preinfusion"],
      ["Rise", "Pour"],
      ["Decline", "Pour"],
    ]);

    await stepRows(page).nth(3).click();
    await button(page, "Duplicate Step").click();

    await expect(stepHeading(page)).toHaveText("Step 5 of 6 · Rise");

    await button(page, "Move Step up").click();
    await button(page, "Move Step up").click();

    await expect(stepHeading(page)).toHaveText("Step 3 of 6 · Rise");
    await expect(listItems(page)).toHaveText([
      /^1\s*Fill/,
      /^2\s*Step 2/,
      /^3\s*Rise/,
      divider,
      /^4\s*Bloom/,
      /^5\s*Rise/,
      /^6\s*Decline/,
    ]);
    await expectChart(page, [
      ["Fill", "Preinfusion"],
      ["Step 2", "Preinfusion"],
      ["Rise", "Preinfusion"],
      ["Bloom", "Pour"],
      ["Rise", "Pour"],
      ["Decline", "Pour"],
    ]);
    await assertTabletSizing(editor(page));

    const postRequest = page.waitForRequest(
      (request) => request.method() === "POST" && request.url().endsWith("/api/v1/profiles"),
    );

    await button(page, "Save").click();

    const added = {
      exit: null,
      flow: 4,
      limiter: null,
      name: "",
      pump: "flow",
      seconds: 10,
      sensor: "coffee",
      temperature: 92,
      transition: "fast",
      volume: 0,
      weight: null,
    };
    const expectedProfile = {
      ...source,
      steps: [fill, added, rise, bloom, rise, decline],
      target_volume_count_start: 3,
    };

    expect((await postRequest).postDataJSON()).toEqual({
      metadata: { [REVISION_MARKER_KEY]: true },
      parentId: "daily-v2",
      profile: expectedProfile,
    });
    await expect(messageStrip(page)).toHaveText("Save: nothing has changed");
    await expect(stepHeading(page)).toHaveText("Step 3 of 6 · Rise");

    const after = await app.readProfiles();

    expect(after.filter((record) => !before.some((entry) => entry.id === record.id))).toEqual([
      expect.objectContaining({ parentId: "daily-v2", profile: expectedProfile }),
    ]);
    assertNoAppErrors(browserSignals);
  });

  test("deletes a Step at once, and Undo brings it back on its side of the divider", async ({
    app,
    browserSignals,
    page,
  }) => {
    await app.gotoScenario({ route: "/workflows", scenarioId: "profile-editor" });

    await openEditor(page, "Daily");
    await stepRows(page).nth(1).click();
    await button(page, "Delete Step").click();

    await expect(deleteToast(page)).toHaveText(/^Deleted Bloom\s*Undo$/);
    await expect(stepHeading(page)).toHaveText("Step 2 of 3 · Rise");
    await expect(listItems(page)).toHaveText([/^1\s*Fill/, divider, /^2\s*Rise/, /^3\s*Decline/]);
    await expectChart(page, [
      ["Fill", "Preinfusion"],
      ["Rise", "Pour"],
      ["Decline", "Pour"],
    ]);

    await expectToastClear(page, [...toolbarButtons, /^Decrease by/, /^Increase by/, "Save"]);

    await deleteToast(page).getByRole("button", { name: "Undo" }).click();

    await expect(deleteToast(page)).toHaveCount(0);
    await expect(stepHeading(page)).toHaveText("Step 2 of 4 · Bloom");
    await expect(listItems(page)).toHaveText([
      /^1\s*Fill/,
      /^2\s*Bloom/,
      divider,
      /^3\s*Rise/,
      /^4\s*Decline/,
    ]);
    await expect(messageStrip(page)).toHaveText("Save: nothing has changed");
    assertNoAppErrors(browserSignals);
  });

  test("refuses Undo once a Step has been added since the delete", async ({ app, page }) => {
    await app.gotoScenario({ route: "/workflows", scenarioId: "profile-editor" });

    await openEditor(page, "Daily");
    await stepRows(page).nth(3).click();
    await button(page, "Delete Step").click();
    await button(page, "Add Step after").click();
    await deleteToast(page).getByRole("button", { name: "Undo" }).click();

    await expect(deleteToast(page)).toHaveText(
      "Can't undo: the Steps changed since Decline was deleted",
    );
    await expect(stepRows(page)).toHaveText([
      /^1\s*Fill/,
      /^2\s*Bloom/,
      /^3\s*Rise/,
      /^4\s*Step 4/,
    ]);
  });

  test("stops adding at 20 Steps, and says why", async ({ app, page }) => {
    await app.gotoScenario({ route: "/workflows", scenarioId: "profile-editor" });

    await openEditor(page, "Twenty steps");

    await expect(button(page, "Add Step after")).toBeDisabled();
    await expect(button(page, "Duplicate Step")).toBeDisabled();
    await expect(editor(page).getByText("A profile holds at most 20 Steps")).toBeVisible();

    await button(page, "Delete Step").click();

    await expect(stepRows(page)).toHaveCount(19);
    await expect(editor(page).getByText("A profile holds at most 20 Steps")).toHaveCount(0);

    await stepColumns(page).nth(18).click();
    await button(page, "Add Step after").click();

    await expect(stepHeading(page)).toHaveText("Step 20 of 20 · Step 20");
    await expect(stepRows(page).nth(19)).toBeInViewport();
    await expect(button(page, "Add Step after")).toBeDisabled();
    await expect(editor(page).getByText("A profile holds at most 20 Steps")).toBeVisible();
  });

  test("stops deleting at one Step, and waits for a Step while Profile settings shows", async ({
    app,
    page,
  }) => {
    await app.gotoScenario({ route: "/workflows", scenarioId: "profile-editor" });

    await openEditor(page, "Daily");

    for (const next of ["Bloom", "Rise", "Decline"]) {
      await button(page, "Delete Step").click();
      await expect(deleteToast(page)).toHaveCount(1);
      await expect(stepRows(page).first()).toContainText(next);
    }

    await expect(listItems(page)).toHaveText([divider, /^1\s*Decline/]);
    await expect(button(page, "Delete Step")).toBeDisabled();
    await expect(button(page, "Move Step up")).toBeDisabled();
    await expect(button(page, "Move Step down")).toBeDisabled();
    await expect(editor(page).getByText("A profile needs at least one Step")).toBeVisible();

    await showProfileSettings(page);

    for (const name of toolbarButtons) {
      await expect(button(page, name)).toBeDisabled();
    }
    await expect(editor(page).getByText("Choose a Step to change the list")).toBeVisible();
  });

  test("moves the divider one Step at a time, and the chart's tint follows", async ({
    app,
    page,
  }) => {
    await app.gotoScenario({ route: "/workflows", scenarioId: "profile-editor" });

    await openEditor(page, "Daily");
    await button(page, "End preinfusion one Step earlier").click();
    await button(page, "End preinfusion one Step earlier").click();

    await expect(listItems(page)).toHaveText([
      divider,
      /^1\s*Fill/,
      /^2\s*Bloom/,
      /^3\s*Rise/,
      /^4\s*Decline/,
    ]);
    await expect(button(page, "End preinfusion one Step earlier")).toBeDisabled();
    await expectChart(page, [
      ["Fill", "Pour"],
      ["Bloom", "Pour"],
      ["Rise", "Pour"],
      ["Decline", "Pour"],
    ]);

    for (let move = 0; move < 4; move += 1) {
      await button(page, "End preinfusion one Step later").click();
    }

    await expect(listItems(page).last()).toHaveText(divider);
    await expect(button(page, "End preinfusion one Step later")).toBeDisabled();
    await expectChart(page, [
      ["Fill", "Preinfusion"],
      ["Bloom", "Preinfusion"],
      ["Rise", "Preinfusion"],
      ["Decline", "Preinfusion"],
    ]);

    await button(page, "End preinfusion one Step earlier").click();
    await button(page, "End preinfusion one Step earlier").click();

    await expect(messageStrip(page)).toHaveText("Save: nothing has changed");
  });

  test("resumes a reordered draft after a reload, with edits following their Step", async ({
    app,
    page,
  }) => {
    await app.gotoScenario({ route: "/workflows", scenarioId: "profile-editor" });

    await openEditor(page, "Daily");
    await stepRows(page).nth(2).click();
    await button(page, "Move Step up").click();
    await tile(page, "Temperature").click();
    await button(page, "Increase by 1 °C").click();
    await page.reload();

    await expect(stepHeading(page)).toHaveText("Step 2 of 4 · Rise");
    await expect(listItems(page)).toHaveText([
      /^1\s*Fill/,
      /^2\s*Rise/,
      divider,
      /^3\s*Bloom/,
      /^4\s*Decline/,
    ]);
    await expect(tile(page, "Temperature")).toContainText("94.0°C");

    await button(page, "Move Step down").click();
    await tile(page, "Temperature").click();
    await button(page, "Decrease by 1 °C").click();

    await expect(stepHeading(page)).toHaveText("Step 3 of 4 · Rise");
    await expect(messageStrip(page)).toHaveText("Save: nothing has changed");
  });
});
