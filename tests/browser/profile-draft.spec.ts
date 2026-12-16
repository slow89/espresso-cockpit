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
  libraryDetail,
  libraryRow,
  messageStrip,
  openEditor,
  showProfileSettings,
  titleButton,
} from "./profile-editor-helpers";

const droppedNotice = "A draft from an earlier version of Cockpit couldn't be restored.";

function draftChip(page: Page, title: string) {
  return page.getByTestId("profiles-header").getByRole("link", { name: `${title} · Resume` });
}

/** Brew's top-bar profile button, which opens the Library. */
function brewProfileButton(page: Page) {
  return page.getByRole("main").getByRole("link", { name: /(profiles|draft)$/i });
}

function droppedNoticeRow(page: Page) {
  return page.getByRole("status").filter({ hasText: droppedNotice });
}

function replaceQuestion(page: Page) {
  return page.getByRole("dialog", { name: "Discard unsaved changes" });
}

test.describe("waiting profile draft", () => {
  test("@smoke flags a waiting draft in the Library and on Brew, and resumes it", async ({
    app,
    browserSignals,
    page,
  }) => {
    await app.gotoScenario({ route: "/", scenarioId: "workflows-default" });

    await expect(brewProfileButton(page)).toContainText("House");
    await expect(brewProfileButton(page)).toHaveAccessibleName(/profiles$/i);
    const cleanBox = await brewProfileButton(page).boundingBox();

    await page.locator("nav").last().getByRole("link", { exact: true, name: "Profiles" }).click();
    await openEditor(page, "Turbo");
    await showProfileSettings(page);
    await editText(page, "Edit notes", "Mid-edit.");
    await button(page, "Library").click();

    await expect(page).toHaveURL(/\/workflows$/);
    await expect(draftChip(page, "Turbo")).toBeVisible();
    await expect(libraryRow(page, "Turbo").getByText("Draft", { exact: true })).toBeVisible();
    await expect(libraryRow(page, "Allonge").getByText("Draft", { exact: true })).toHaveCount(0);
    await expect(libraryDetail(page).getByText("Draft", { exact: true })).toBeVisible();
    await expect(
      libraryDetail(page).getByRole("button", { exact: true, name: "Resume" }),
    ).toBeVisible();
    await assertTabletSizing(page.getByTestId("profiles-header"));
    await assertTabletSizing(page.getByTestId("profile-library"));
    await assertNoCriticalOverflow(page);

    // Another profile has no draft, so it still reads Edit.
    await libraryRow(page, "Allonge").click();
    await expect(libraryDetail(page).getByText("Draft", { exact: true })).toHaveCount(0);
    await expect(
      libraryDetail(page).getByRole("button", { exact: true, name: "Edit" }),
    ).toBeVisible();

    // The chip is in the strip above Shot setup too.
    await page.getByRole("button", { exact: true, name: "Shot setup" }).click();
    await expect(draftChip(page, "Turbo")).toBeVisible();
    await page.getByRole("button", { exact: true, name: "Library" }).click();

    await page.locator("nav").last().getByRole("link", { exact: true, name: "Brew" }).click();

    await expect(brewProfileButton(page)).toHaveAccessibleName(/draft$/i);
    await expect(brewProfileButton(page).getByText("Draft", { exact: true })).toBeVisible();
    await expect(brewProfileButton(page).getByText("Profiles", { exact: true })).toBeHidden();
    expect(await brewProfileButton(page).boundingBox()).toEqual(cleanBox);

    await brewProfileButton(page).click();

    await expect(page).toHaveURL(/\/workflows$/);

    await draftChip(page, "Turbo").click();

    await expect(page).toHaveURL(/\/workflows\/edit$/);
    await expect(titleButton(page)).toContainText("Turbo");
    await showProfileSettings(page);
    await expect(editor(page)).toContainText("Mid-edit.");
    await expect(editor(page).getByText("Draft", { exact: true })).toBeVisible();
    await assertTabletSizing(editor(page));
    await assertNoCriticalOverflow(page);

    // Leaving by Brew, then Android back, then a reload, still keeps it.
    await button(page, "Brew").click();
    await expect(page).toHaveURL(/\/$/);
    await expect(brewProfileButton(page)).toHaveAccessibleName(/draft$/i);
    await page.goBack();
    await showProfileSettings(page);
    await expect(editor(page)).toContainText("Mid-edit.");
    await page.goBack();
    await expect(page).toHaveURL(/\/workflows$/);
    await page.reload();

    await expect(draftChip(page, "Turbo")).toBeVisible();

    // Opening the same profile resumes its draft without asking.
    await openEditor(page, "Turbo", "Resume");

    await expect(replaceQuestion(page)).toHaveCount(0);
    await showProfileSettings(page);
    await expect(editor(page)).toContainText("Mid-edit.");
    expect(
      (await app.readProfiles()).find((record) => record.id === "profile:turbo")?.profile.notes,
    ).toBe("Fast and bright.");
    // The reload cancels whatever the page had in flight.
    assertNoAppErrors(browserSignals, {
      allowedNetworkFailures: [{ failure: "net::ERR_ABORTED", path: "/api/v1/" }],
    });
  });

  test("Discard changes resets the draft in one tap, and a clean draft isn't flagged or guarded", async ({
    app,
    page,
  }) => {
    await app.gotoScenario({ route: "/workflows", scenarioId: "workflows-default" });

    await openEditor(page, "Turbo");

    await expect(button(page, "Discard changes")).toHaveCount(0);

    await editText(page, /^Edit title: /, "Turbo light");
    await showProfileSettings(page);
    await editText(page, "Edit notes", "Mid-edit.");

    await expect(button(page, "Discard changes")).toBeVisible();
    await assertTabletSizing(editor(page).locator("header"));

    await button(page, "Discard changes").click();

    await expect(titleButton(page)).toContainText("Turbo");
    await expect(editor(page)).toContainText("Fast and bright.");
    await expect(editor(page).getByText("Draft", { exact: true })).toHaveCount(0);
    await expect(button(page, "Discard changes")).toHaveCount(0);
    await expect(messageStrip(page)).toHaveText("Save: nothing has changed");

    await button(page, "Library").click();

    await expect(page.getByTestId("profiles-header").getByRole("link")).toHaveCount(0);
    await expect(libraryRow(page, "Turbo").getByText("Draft", { exact: true })).toHaveCount(0);
    await expect(
      libraryDetail(page).getByRole("button", { exact: true, name: "Edit" }),
    ).toBeVisible();

    // The clean draft is still stored, so the editor route opens it.
    await page.goto("/workflows/edit");

    await expect(titleButton(page)).toContainText("Turbo");

    await page.goto("/");

    await expect(brewProfileButton(page)).toHaveAccessibleName(/profiles$/i);

    // Nothing guards a clean draft.
    await page.goto("/workflows");
    await openEditor(page, "Allonge");

    await expect(titleButton(page)).toContainText("Allonge");
  });

  test("asks before another profile replaces a waiting draft", async ({ app, page }) => {
    await app.gotoScenario({ route: "/workflows", scenarioId: "workflows-default" });

    await openEditor(page, "Turbo");
    await editText(page, /^Edit title: /, "Turbo light");
    await button(page, "Library").click();
    await libraryRow(page, "Allonge").click();
    await libraryDetail(page).getByRole("button", { exact: true, name: "Edit" }).click();

    await expect(replaceQuestion(page)).toContainText(
      "Turbo light has unsaved changes. Opening Allonge discards them.",
    );
    await assertTabletSizing(replaceQuestion(page));

    await replaceQuestion(page).getByRole("button", { exact: true, name: "Cancel" }).click();

    await expect(replaceQuestion(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/workflows$/);
    await expect(draftChip(page, "Turbo light")).toBeVisible();

    await libraryDetail(page).getByRole("button", { exact: true, name: "Edit" }).click();
    await replaceQuestion(page)
      .getByRole("button", { exact: true, name: "Discard and open" })
      .click();

    await expect(page).toHaveURL(/\/workflows\/edit$/);
    await expect(titleButton(page)).toContainText("Allonge");
    await expect(editor(page).getByText("Draft", { exact: true })).toHaveCount(0);

    await button(page, "Library").click();

    await expect(page.getByTestId("profiles-header").getByRole("link")).toHaveCount(0);
    await expect(libraryRow(page, "Turbo").getByText("Draft", { exact: true })).toHaveCount(0);
    expect(
      (await app.readProfiles()).find((record) => record.id === "profile:turbo")?.profile.title,
    ).toBe("Turbo");
  });

  test("@smoke drops a stored draft from an earlier store version, with a one-time notice", async ({
    app,
    browserSignals,
    page,
  }) => {
    await app.gotoScenario({ route: "/workflows", scenarioId: "workflows-default" });
    await expect(libraryRow(page, "Turbo")).toBeVisible();
    await page.evaluate(() => {
      const profile = { steps: [], title: "Turbo" };

      window.localStorage.setItem(
        "espresso-cockpit-profile-draft",
        JSON.stringify({
          state: {
            current: {
              base: profile,
              draft: { ...profile, notes: "From an older Cockpit." },
              kind: "edit",
              source: { recordId: "profile:turbo", title: "Turbo" },
            },
          },
          version: 0,
        }),
      );
    });

    // A redeploy reloads the editor where the operator left it.
    await page.goto("/workflows/edit");

    await expect(page).toHaveURL(/\/workflows$/);
    await expect(droppedNoticeRow(page)).toBeVisible();
    await expect(libraryRow(page, "Turbo")).toBeVisible();
    await expect(page.getByTestId("profiles-header").getByRole("link")).toHaveCount(0);
    await expect(libraryRow(page, "Turbo").getByText("Draft", { exact: true })).toHaveCount(0);
    await assertTabletSizing(droppedNoticeRow(page));
    await assertNoCriticalOverflow(page);

    // It waits until it's been read.
    await page.reload();
    await expect(droppedNoticeRow(page)).toBeVisible();

    await droppedNoticeRow(page).getByRole("button", { exact: true, name: "Dismiss" }).click();

    await expect(droppedNoticeRow(page)).toHaveCount(0);

    await page.reload();

    await expect(page.getByTestId("profile-library")).toBeVisible();
    await expect(droppedNoticeRow(page)).toHaveCount(0);
    await page.goto("/workflows/edit");
    await expect(page).toHaveURL(/\/workflows$/);
    await expect(libraryRow(page, "Turbo")).toBeVisible();
    await expect(droppedNoticeRow(page)).toHaveCount(0);
    assertNoAppErrors(browserSignals, {
      allowedNetworkFailures: [{ failure: "net::ERR_ABORTED", path: "/api/v1/" }],
    });
  });
});
