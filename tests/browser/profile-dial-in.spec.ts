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
  profileOf,
  tile,
  withStep,
} from "./profile-editor-helpers";

function workflowWrites(page: Page) {
  const writes: unknown[] = [];
  page.on("request", (request) => {
    if (request.method() === "PUT" && request.url().endsWith("/api/v1/workflow")) {
      writes.push(request.postDataJSON());
    }
  });
  return writes;
}

async function hotter(page: Page) {
  await tile(page, "Temperature").click();
  await button(page, "Increase by 1 °C").click();
}

test("@smoke edits the loaded copy from both entries, tries it, discards untried changes and reverts", async ({
  app,
  page,
  browserSignals,
}) => {
  await app.gotoScenario({ route: "/workflows", scenarioId: "workflows-differs" });
  const initial = await app.readWorkflow();
  const before = await app.readProfiles();
  const saved = profileOf(before, "profile:active").profile;
  const trial = withStep(initial.profile!, 0, { temperature: 94 });
  const writes = workflowWrites(page);
  await openEditor(page, "House");
  await expect(tile(page, "Temperature")).toContainText("93.0°C");
  await hotter(page);
  await button(page, "Library").click();
  const strip = page.getByTestId("loaded-profile-strip");
  await expect(strip.getByText("Draft", { exact: true })).toBeVisible();
  await expect(page.getByTestId("profiles-header").getByRole("link")).toHaveCount(0);
  await strip.getByRole("button", { name: "Resume" }).click();
  await expect(tile(page, "Temperature")).toContainText("94.0°C");
  const actions = page.getByRole("group", { name: "Profile actions" }).getByRole("button");
  await expect(actions).toHaveCount(5);
  await expect(actions.last()).toHaveText("Save");
  await assertTabletSizing(editor(page));
  await assertNoCriticalOverflow(page);
  await button(page, "Use for next shot").click();
  await expect(button(page, "Discard changes")).toHaveCount(0);
  await expect(button(page, "Save")).toBeEnabled();
  expect(await app.readWorkflow()).toEqual({ ...initial, profile: trial });
  await hotter(page);
  await button(page, "Discard changes").click();
  await expect(tile(page, "Temperature")).toContainText("94.0°C");
  await button(page, "Library").click();
  await expect(strip).toContainText("Differs from saved");
  await button(page, "Edit loaded").click();
  await button(page, "Revert to saved").click();
  await expect(tile(page, "Temperature")).toContainText("92.0°C");
  expect(await app.readWorkflow()).toEqual({ ...initial, profile: saved });
  expect(writes).toEqual([{ profile: trial }, { profile: saved }]);
  expect(await app.readProfiles()).toEqual(before);
  assertNoAppErrors(browserSignals);
});

test("keeps a pending title through a trial and saves the trial as a Revision", async ({
  app,
  page,
}) => {
  await app.gotoScenario({ route: "/workflows", scenarioId: "workflows-library" });
  const source = profileOf(await app.readProfiles(), "house-v2");
  const trial = withStep(source.profile, 0, { temperature: 93 });
  const writes = workflowWrites(page);
  await button(page, "Edit loaded").click();
  await hotter(page);
  await editText(page, /^Edit title:/, "Morning");
  await button(page, "Use for next shot").click();
  await expect(editor(page).getByText("Differs from saved")).toBeVisible();
  await expect(button(page, "Edit title: Morning")).toBeVisible();
  await button(page, "Save").click();
  await expect.poll(async () => (await app.readWorkflow()).profile?.title).toBe("Morning");
  const profile = { ...trial, title: "Morning" };
  expect(writes).toEqual([{ profile: trial }, { profile }]);
  expect(await app.readProfiles()).toContainEqual(
    expect.objectContaining({ parentId: source.id, profile }),
  );
});

test("saves a loaded rename even if loading it fails", async ({ app, page }) => {
  await app.gotoScenario({ route: "/workflows", scenarioId: "workflows-library" });
  const before = await app.readWorkflow();
  await button(page, "Edit loaded").click();
  await editText(page, /^Edit title:/, "Morning");
  await app.failNext({
    path: "/api/v1/workflow",
    method: "PUT",
    status: 500,
    body: { error: "Cannot upload" },
  });
  await button(page, "Save").click();
  await expect(messageStrip(page)).toContainText(
    "Saved, but the profile wasn't loaded. Cannot upload",
  );
  expect(profileOf(await app.readProfiles(), "house-v2").profile.title).toBe("Morning");
  expect(await app.readWorkflow()).toEqual(before);
});

test("@smoke asks before either replacement and saves and loads only after confirmation", async ({
  app,
  page,
  browserSignals,
}) => {
  await app.gotoScenario({ route: "/workflows", scenarioId: "workflows-differs" });
  const before = await app.readProfiles();
  const workflow = await app.readWorkflow();
  const writes = workflowWrites(page);
  await openEditor(page, "Turbo");
  await editText(page, /^Edit title:/, "Fast");
  for (const label of ["Use for next shot", "Save & use"]) {
    await button(page, label).click();
    await expect(page.getByRole("dialog")).toContainText(
      "House has unsaved changes. Loading another profile discards them.",
    );
    await button(page, "Cancel").click();
    expect(await app.readProfiles()).toEqual(before);
    expect(writes).toHaveLength(0);
  }
  await button(page, "Save & use").click();
  await button(page, "Discard and load").click();
  await expect(editor(page).getByText("Loaded", { exact: true })).toBeVisible();
  const profile = { ...profileOf(before, "profile:turbo").profile, title: "Fast" };
  expect(profileOf(await app.readProfiles(), "profile:turbo").profile).toEqual(profile);
  expect(await app.readWorkflow()).toEqual({ ...workflow, profile });
  expect(writes).toEqual([{ profile }]);
  assertNoAppErrors(browserSignals);
});

test("@smoke a shot blocks writes to the Workflow but leaves editing and other saves available", async ({
  app,
  page,
}) => {
  await app.gotoScenario({ route: "/workflows", scenarioId: "workflows-differs" });
  const writes = workflowWrites(page);
  await button(page, "Edit loaded").click();
  await app.advanceStep();
  await expect(messageStrip(page)).toContainText("Available when the shot ends");
  await hotter(page);
  await expect(tile(page, "Temperature")).toContainText("94.0°C");
  for (const label of ["Save", "Use for next shot", "Revert to saved"])
    await expect(button(page, label)).toBeDisabled();
  await button(page, "Library").click();
  await libraryRow(page, "Turbo").click();
  await libraryDetail(page).getByRole("button", { name: "Edit", exact: true }).click();
  await button(page, "Discard and open").click();
  await editText(page, /^Edit title:/, "Fast");
  await expect(button(page, "Save & use")).toBeDisabled();
  await expect(button(page, "Use for next shot")).toBeDisabled();
  await button(page, "Save").click();
  await expect(button(page, "Discard changes")).toHaveCount(0);
  expect(profileOf(await app.readProfiles(), "profile:turbo").profile.title).toBe("Fast");
  expect(writes).toHaveLength(0);
});

test("rechecks the gate if a shot starts during a library save", async ({ app, page }) => {
  await app.gotoScenario({ route: "/workflows", scenarioId: "workflows-differs" });
  const writes = workflowWrites(page);
  await button(page, "Edit loaded").click();
  await page.route("**/api/v1/profiles", async (route) => {
    await app.advanceStep();
    await expect(messageStrip(page)).toContainText("Available when the shot ends");
    await route.continue();
  });
  await button(page, "Save").click();
  await expect(messageStrip(page)).toContainText("Saved, but the profile wasn't loaded");
  expect(profileOf(await app.readProfiles(), "profile:active").visibility).toBe("hidden");
  expect(writes).toHaveLength(0);
});

test("edits a Workflow-only profile, keeps a collision open and saves it as new after a change", async ({
  app,
  page,
}) => {
  await app.gotoScenario({ route: "/workflows", scenarioId: "workflows-not-saved" });
  const writes = workflowWrites(page);
  await button(page, "Edit loaded").click();
  await expect(button(page, "Revert to saved")).toHaveCount(0);
  await button(page, "Save").click();
  await expect(messageStrip(page)).toContainText("Identical to House");
  expect(writes).toHaveLength(0);
  await hotter(page);
  await button(page, "Save").click();
  await expect(button(page, "Revert to saved")).toBeEnabled();
  await expect.poll(() => writes.length).toBe(1);
  expect(await app.readProfiles()).toContainEqual(
    expect.objectContaining({ profile: (await app.readWorkflow()).profile, parentId: null }),
  );
});

test("Brew returns to the same post-shot summary", async ({ app, page }, testInfo) => {
  test.skip(!["tablet-7-landscape", "tablet-sm-portrait"].includes(testInfo.project.name));
  await app.gotoScenario({ route: "/", scenarioId: "dashboard-post-shot-summary" });
  await app.advanceStep();
  await expect(page.getByTestId("dashboard-tablet-shot-workspace")).toBeVisible();
  await app.advanceStep();
  await expect(page.getByText("18.6 g").first()).toBeVisible();
  await app.advanceStep();
  await app.advanceStep();
  const summary = page.getByTestId("dashboard-tablet-post-shot-summary");
  await expect(summary).toContainText("18.6 g");
  await page.locator("nav").last().getByRole("link", { name: "Profiles" }).click();
  await button(page, "Edit loaded").click();
  await hotter(page);
  await button(page, "Brew").click();
  await expect(summary).toContainText("House");
  await expect(summary).toContainText("6.0s");
  await expect(summary).toContainText("18.6 g");
});

test("disables a stale confirmation when a refetch finds a different trial", async ({
  app,
  page,
}) => {
  await page.clock.install();
  await app.gotoScenario({ route: "/workflows", scenarioId: "workflows-differs" });
  const writes = workflowWrites(page);
  await openEditor(page, "Turbo");
  await editText(page, /^Edit title:/, "Fast");
  await button(page, "Save & use").click();
  await expect(page.getByRole("dialog")).toContainText("House has unsaved changes");
  await app.loadScenario("workflows-not-saved");
  await page.clock.fastForward(6000);
  const refetch = page.waitForResponse((response) => response.url().endsWith("/api/v1/workflow"));
  await page.evaluate(() => {
    window.dispatchEvent(new Event("offline"));
    window.dispatchEvent(new Event("online"));
  });
  await refetch;
  await expect(page.getByRole("dialog")).toContainText("The loaded profile changed");
  await expect(button(page, "Discard and load")).toBeDisabled();
  await button(page, "Cancel").click();
  await button(page, "Save & use").click();
  await expect(page.getByRole("dialog")).toContainText("Scratch trial has unsaved changes");
  expect(writes).toHaveLength(0);
  expect(profileOf(await app.readProfiles(), "profile:turbo").profile.title).toBe("Turbo");
});

test("a lost machine stream invalidates a previously idle reading", async ({ app, page }) => {
  let disconnect!: () => Promise<void>;
  await page.routeWebSocket("**/ws/v1/machine/snapshot", (ws) => {
    ws.connectToServer();
    disconnect = () => ws.close();
  });
  await app.gotoScenario({ route: "/workflows", scenarioId: "workflows-differs" });
  await button(page, "Edit loaded").click();
  await expect(button(page, "Save")).toBeEnabled();
  await disconnect();
  await expect(messageStrip(page)).toContainText("Available when the shot ends");
  await expect(button(page, "Save")).toBeDisabled();
  await expect(button(page, "Use for next shot")).toBeDisabled();
  await expect(button(page, "Revert to saved")).toBeDisabled();
});

test("keeps a removed loaded profile's draft linked and guarded", async ({ app, page }) => {
  await app.gotoScenario({ route: "/workflows", scenarioId: "workflows-busy" });
  await button(page, "Edit loaded").click();
  await hotter(page);
  await button(page, "Library").click();
  await button(page, "More profile actions").click();
  await button(page, "Hide").click();
  const strip = page.getByTestId("loaded-profile-strip");
  await expect(strip).toContainText("Not saved");
  await strip.getByRole("button", { name: "Resume" }).click();
  await expect(tile(page, "Temperature")).toContainText("93.0°C");
  await expect(button(page, "Save & use")).toHaveCount(0);
  await expect(button(page, "Revert to saved")).toHaveCount(0);
  await expect(button(page, "Save")).toBeDisabled();
});

test("a notes-only trial is protected and Revert waits for the saved copy", async ({
  app,
  hasTouch,
  page,
}) => {
  await app.gotoScenario({ route: "/workflows", scenarioId: "workflows-library" });
  const saved = await app.readWorkflow();
  await button(page, "Edit loaded").click();
  await button(page, "Profile settings").click();
  await editText(page, "Edit notes", "Trial notes");
  await button(page, "Use for next shot").click();
  await expect(button(page, "Discard changes")).toHaveCount(0);
  await button(page, "Library").click();
  await openEditor(page, "House decaf");
  await button(page, "Use for next shot").click();
  await expect(page.getByRole("dialog")).toContainText("House has unsaved changes");
  await button(page, "Cancel").click();
  await button(page, "Library").click();
  await button(page, "Edit loaded").click();
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/v1/workflow", async (route) => {
    if (route.request().method() === "PUT") await wait;
    await route.continue();
  });
  const title = await button(page, "Edit title: House").boundingBox();
  if (!title) throw new Error("Missing title button");
  const revert = button(page, "Revert to saved");
  await revert.click();
  await expect(revert).toBeDisabled();
  const x = title.x + title.width / 2;
  const y = title.y + title.height / 2;
  if (hasTouch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect((await app.readWorkflow()).profile?.notes).toBe("Trial notes");
  release();
  await expect(revert).toBeEnabled();
  expect(await app.readWorkflow()).toEqual(saved);
  await hotter(page);
  await button(page, "Discard changes").click();
  await expect(button(page, "Save")).toBeDisabled();
});
