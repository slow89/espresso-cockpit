import type { Page } from "@playwright/test";

import {
  assertNoAppErrors,
  assertNoCriticalOverflow,
  assertTabletSizing,
  expect,
  test,
} from "./fixtures";

function libraryRow(page: Page, title: string) {
  return page.getByTestId("library-row").filter({
    has: page.getByText(title, { exact: true }),
  });
}

function editor(page: Page) {
  return page.getByTestId("profile-editor");
}

function messageStrip(page: Page) {
  return page.getByTestId("editor-message-strip");
}

function button(page: Page, name: string | RegExp) {
  return page.getByRole("button", { exact: typeof name === "string", name });
}

function titleButton(page: Page) {
  return editor(page).getByRole("button", { name: /^Edit title: / });
}

async function openEditor(page: Page, title: string) {
  await libraryRow(page, title).click();
  await page
    .getByTestId("library-detail")
    .getByRole("button", { exact: true, name: "Edit" })
    .click();
  await expect(page).toHaveURL(/\/workflows\/edit$/);
}

/** The panel shows the selected Step until Profile settings is picked in the left column. */
async function showProfileSettings(page: Page) {
  await button(page, "Profile settings").click();
}

/** Opens the text sheet from `opener`, replaces its text, and taps Done. */
async function editText(page: Page, opener: string | RegExp, text: string) {
  await editor(page).getByRole("button", { name: opener }).click();

  const sheet = page.getByRole("dialog");

  await sheet.getByRole("textbox").fill(text);
  await sheet.getByRole("button", { exact: true, name: "Done" }).click();
  await expect(sheet).toBeHidden();
}

test.describe("profile editor", () => {
  test("@smoke saves a title, author, and notes change in place", async ({
    app,
    browserSignals,
    page,
  }) => {
    await app.gotoScenario({ route: "/workflows", scenarioId: "workflows-library" });
    const before = (await app.readProfiles()).find((record) => record.id === "house-decaf");

    await openEditor(page, "House decaf");

    await expect(page.locator("nav")).toBeHidden();
    await expect(button(page, "Library")).toBeVisible();
    await expect(button(page, "Brew")).toBeVisible();
    await expect(titleButton(page)).toContainText("House decaf");
    await expect(editor(page).getByText("Editing", { exact: true })).toBeVisible();
    await expect(button(page, "Save")).toBeDisabled();
    await expect(messageStrip(page)).toHaveText("Save: nothing has changed");
    await assertTabletSizing(editor(page));
    await assertNoCriticalOverflow(page);

    await titleButton(page).click();
    await assertTabletSizing(page.getByRole("dialog"));
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();

    await editText(page, /^Edit title: /, "  Afternoon decaf  ");
    await showProfileSettings(page);
    await editText(page, "Edit author", "Sam");
    await editText(page, "Edit notes", "Sweeter at 92 °C.\nGrind one step finer.");

    await expect(titleButton(page)).toContainText("Afternoon decaf");
    await expect(editor(page).getByText("Draft", { exact: true })).toBeVisible();
    await expect(messageStrip(page)).toBeHidden();

    const putRequest = page.waitForRequest(
      (request) => request.method() === "PUT" && request.url().includes("/api/v1/profiles/"),
    );

    await button(page, "Save").click();

    const sent = (await putRequest).postDataJSON() as Record<string, unknown>;

    expect(Object.keys(sent)).toEqual(["profile"]);
    expect(sent.profile).toEqual({
      ...before?.profile,
      author: "Sam",
      notes: "Sweeter at 92 °C.\nGrind one step finer.",
      title: "Afternoon decaf",
    });

    await expect(messageStrip(page)).toHaveText("Save: nothing has changed");
    await expect(button(page, "Save")).toBeDisabled();
    await expect(editor(page).getByText("Draft", { exact: true })).toHaveCount(0);
    await expect(page).toHaveURL(/\/workflows\/edit$/);

    const saved = (await app.readProfiles()).find((record) => record.id === "house-decaf");

    expect(saved).toEqual({
      ...before,
      profile: {
        ...before?.profile,
        author: "Sam",
        notes: "Sweeter at 92 °C.\nGrind one step finer.",
        title: "Afternoon decaf",
      },
      updatedAt: expect.any(String),
    });
    expect(saved?.metadata).toEqual({ "another.app": { shelf: "afternoon" } });
    expect(saved?.parentId).toBe("house-v1");
    expect((await app.readWorkflow()).profile?.title).toBe("House");

    await button(page, "Library").click();

    await expect(page).toHaveURL(/\/workflows$/);
    await expect(libraryRow(page, "Afternoon decaf")).toHaveAttribute("aria-current", "true");
    await expect(page.getByRole("heading", { name: "Afternoon decaf" })).toBeVisible();
    await expect(page.getByTestId("library-detail")).toContainText("Sam · Espresso · 3 Steps");
    assertNoAppErrors(browserSignals);
  });

  test("keeps the draft through a reload, and falls back to the Library without one", async ({
    app,
    browserSignals,
    page,
  }) => {
    await app.gotoScenario({ route: "/workflows/edit", scenarioId: "workflows-default" });

    await expect(page).toHaveURL(/\/workflows$/);
    await expect(page.getByTestId("profile-library")).toBeVisible();

    await openEditor(page, "Turbo");
    await showProfileSettings(page);
    await editText(page, "Edit notes", "Mid-edit.");

    await page.reload();

    await expect(page).toHaveURL(/\/workflows\/edit$/);
    await expect(titleButton(page)).toContainText("Turbo");
    await showProfileSettings(page);
    await expect(editor(page)).toContainText("Mid-edit.");
    await expect(editor(page).getByText("Draft", { exact: true })).toBeVisible();
    await expect(button(page, "Save")).toBeEnabled();

    // Android back, after the reload has cleared the Library's own state.
    await page.goBack();

    await expect(page).toHaveURL(/\/workflows$/);
    await expect(libraryRow(page, "Turbo")).toHaveAttribute("aria-current", "true");
    await expect(page.getByTestId("library-detail")).toContainText("Fast and bright.");

    await openEditor(page, "Turbo");
    await showProfileSettings(page);

    await expect(editor(page)).toContainText("Mid-edit.");
    expect(
      (await app.readProfiles()).find((record) => record.id === "profile:turbo")?.profile,
    ).toMatchObject({ notes: "Fast and bright." });
    // The reload cancels whatever the page had in flight.
    assertNoAppErrors(browserSignals, {
      allowedNetworkFailures: [{ failure: "net::ERR_ABORTED", path: "/api/v1/" }],
    });
  });

  test("leaves only when asked: Library, Brew, and Android back", async ({ app, page }) => {
    await app.gotoScenario({ route: "/workflows", scenarioId: "workflows-default" });

    await openEditor(page, "Allonge");

    await button(page, "Brew").click();

    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator("nav").last()).toBeVisible();

    await page.goBack();

    await expect(titleButton(page)).toContainText("Allonge");

    await button(page, "Library").click();

    await expect(page).toHaveURL(/\/workflows$/);
    await expect(libraryRow(page, "Allonge")).toHaveAttribute("aria-current", "true");

    await libraryRow(page, "Turbo").click();
    await openEditor(page, "Allonge");
    await page.goBack();

    await expect(page).toHaveURL(/\/workflows$/);
    await expect(libraryRow(page, "Allonge")).toHaveAttribute("aria-current", "true");
  });

  test("locks a Bundled Profile's title, author, and notes, with the reason", async ({
    app,
    page,
  }) => {
    await app.gotoScenario({ route: "/workflows", scenarioId: "workflows-default" });

    await openEditor(page, "House");

    for (const badge of ["Editing", "Loaded", "Bundled"]) {
      await expect(editor(page).getByText(badge, { exact: true })).toBeVisible();
    }

    await expect(titleButton(page)).toBeDisabled();
    await showProfileSettings(page);
    await expect(button(page, "Edit author")).toBeDisabled();
    await expect(button(page, "Edit notes")).toBeDisabled();
    await expect(messageStrip(page)).toContainText(
      "A Bundled Profile's title, author, and notes unlock once something it runs has changed",
    );
    await expect(messageStrip(page)).toContainText("Save: nothing has changed");
    await assertTabletSizing(page.getByTestId("profile-editor"));
  });

  test("blocks Save only on a new title clash, and counts undone edits as no change", async ({
    app,
    page,
  }) => {
    await app.gotoScenario({ route: "/workflows", scenarioId: "workflows-default" });

    await openEditor(page, "Turbo");

    await titleButton(page).click();

    const sheet = page.getByRole("dialog");

    await sheet.getByRole("textbox").fill(" allonge ");
    await expect(sheet).toContainText("Another profile is titled Allonge.");
    await sheet.getByRole("textbox").fill("  ");
    await expect(sheet).toContainText("A profile needs a title.");
    await expect(sheet.getByRole("button", { name: "Done" })).toBeDisabled();
    await sheet.getByRole("textbox").fill(" allonge ");
    await sheet.getByRole("button", { name: "Done" }).click();

    await expect(titleButton(page)).toContainText("allonge");
    await expect(messageStrip(page)).toHaveText("Save: another profile is titled Allonge");
    await expect(button(page, "Save")).toBeDisabled();

    await editText(page, /^Edit title: /, "TURBO");

    await expect(messageStrip(page)).toBeHidden();
    await expect(button(page, "Save")).toBeEnabled();

    await editText(page, /^Edit title: /, "Turbo");
    await showProfileSettings(page);
    await editText(page, "Edit author", "Sam");
    await editText(page, "Edit author", "Decent");

    await expect(messageStrip(page)).toHaveText("Save: nothing has changed");
    await expect(editor(page).getByText("Draft", { exact: true })).toHaveCount(0);
  });

  test("shows the Bridge's detailed message when a Save fails", async ({
    app,
    browserSignals,
    page,
  }) => {
    await app.gotoScenario({ route: "/workflows", scenarioId: "workflows-default" });

    await openEditor(page, "Turbo");
    await showProfileSettings(page);
    await editText(page, "Edit notes", "Brighter.");
    await app.failNext({
      body: { error: "Invalid request", message: "Invalid argument(s): Profile not found" },
      method: "PUT",
      path: "/api/v1/profiles/profile:turbo",
      status: 400,
    });

    await button(page, "Save").click();

    await expect(messageStrip(page)).toHaveText("Invalid argument(s): Profile not found");
    await expect(button(page, "Save")).toBeEnabled();
    await expect(editor(page).getByText("Draft", { exact: true })).toBeVisible();

    await button(page, "Save").click();

    await expect(messageStrip(page)).toHaveText("Save: nothing has changed");
    expect(
      (await app.readProfiles()).find((record) => record.id === "profile:turbo")?.profile.notes,
    ).toBe("Brighter.");
    assertNoAppErrors(browserSignals, {
      allowedMessages: ["status of 400"],
      allowedStatusPaths: ["/api/v1/profiles/profile"],
    });
  });

  test("the fake Bridge refuses a profile edit on a Bundled record", async ({ app, request }) => {
    await app.loadScenario("workflows-default");

    const [bundled] = (await app.readProfiles()).filter((record) => record.isDefault);
    const response = await request.put(
      `http://127.0.0.1:18080/api/v1/profiles/${encodeURIComponent(bundled?.id ?? "")}`,
      { data: { profile: { ...bundled?.profile, notes: "Changed." } } },
    );

    expect(response.status()).toBe(400);
    expect(await response.json()).toEqual({
      error: "Invalid request",
      message: "Invalid argument(s): Cannot modify default profile content",
    });
  });
});
