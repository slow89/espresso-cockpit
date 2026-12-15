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
  stepRows,
  tile,
  titleButton,
  withStep,
} from "./profile-editor-helpers";

const scenario = { route: "/workflows", scenarioId: "profile-editor" } as const;

test("@smoke creates the one-Step New profile without a parent", async ({
  app,
  browserSignals,
  page,
}) => {
  await app.gotoScenario(scenario);
  const before = await app.readProfiles();

  await button(page, "Pour-over").click();
  await button(page, "+ New").click();
  await expect(titleButton(page)).toHaveText("New profile");
  await expect(editor(page).getByText("New", { exact: true })).toBeVisible();
  await expect(stepRows(page)).toHaveText([/^1\s*Step 1\s*P 9\.0 bar$/]);
  await assertTabletSizing(editor(page));
  await assertNoCriticalOverflow(page);

  await editText(page, /^Edit title: /, " daily ");
  await expect(messageStrip(page)).toContainText("another profile is titled Daily");
  await expect(button(page, "Save")).toBeDisabled();
  await button(page, "Discard changes").click();
  await expect(titleButton(page)).toHaveText("New profile");
  expect(await app.readProfiles()).toEqual(before);

  await button(page, "Save").click();
  await expect(messageStrip(page)).toHaveText("Save: nothing has changed");
  const after = await app.readProfiles();
  expect(after).toHaveLength(before.length + 1);
  expect(after.find((record) => record.profile.title === "New profile")).toMatchObject({
    parentId: null,
    metadata: {},
    visibility: "visible",
    profile: {
      title: "New profile",
      author: "",
      beverage_type: "espresso",
      version: "2",
      target_volume_count_start: 0,
      target_volume: 0,
      target_weight: 0,
      tank_temperature: 0,
      steps: [
        {
          name: "Step 1",
          pressure: 9,
          pump: "pressure",
          sensor: "coffee",
          temperature: 93,
          seconds: 30,
          transition: "fast",
          volume: 0,
          weight: null,
          exit: null,
          limiter: null,
        },
      ],
    },
  });
  await button(page, "Library").click();
  await expect(libraryRow(page, "New profile")).toHaveAttribute("aria-current", "true");
  await button(page, "+ New").click();
  await expect(titleButton(page)).toHaveText("New profile 2");
  assertNoAppErrors(browserSignals);
});

test("@smoke duplicates a Bundled Profile only after a change to how it runs", async ({
  app,
  browserSignals,
  page,
}) => {
  await app.gotoScenario(scenario);
  const before = await app.readProfiles();
  const source = profileOf(before, "bundled-londonium");
  await libraryRow(page, "Londonium").click();
  await button(page, "Duplicate").click();

  await expect(titleButton(page)).toHaveText("Londonium copy");
  await expect(editor(page).getByText("Copy", { exact: true })).toBeVisible();
  await expect(button(page, "Save")).toBeDisabled();
  await expect(messageStrip(page)).toContainText("A copy must change how the profile runs");
  await editText(page, /^Edit title: /, "Lever");
  await expect(button(page, "Save")).toBeDisabled();
  await tile(page, "Temperature").click();
  await button(page, "Increase by 1 °C").click();
  await expect(button(page, "Save")).toBeEnabled();
  await editText(page, /^Edit title: /, "LONDONIUM");
  await expect(messageStrip(page)).toContainText("another profile is titled Londonium");
  await expect(button(page, "Save")).toBeDisabled();
  await button(page, "Discard changes").click();
  await expect(titleButton(page)).toHaveText("Londonium copy");
  await expect(button(page, "Save")).toBeDisabled();
  await button(page, "Increase by 1 °C").click();
  expect(await app.readProfiles()).toEqual(before);
  await button(page, "Save").click();

  await expect(messageStrip(page)).toHaveText("Save: nothing has changed");
  const after = await app.readProfiles();
  expect(after).toHaveLength(before.length + 1);
  expect(profileOf(after, source.id)).toEqual(source);
  expect(after.find((record) => record.profile.title === "Londonium copy")).toMatchObject({
    parentId: source.id,
    metadata: {},
    visibility: "visible",
    isDefault: false,
    profile: { ...withStep(source.profile, 0, { temperature: 93 }), title: "Londonium copy" },
  });

  await button(page, "Library").click();
  await expect(libraryRow(page, "Londonium")).toBeVisible();
  await expect(libraryRow(page, "Londonium copy")).toHaveAttribute("aria-current", "true");
  await expect(libraryRow(page, "Londonium copy")).toContainText("↳");
  await expect(libraryDetail(page)).toContainText("Copy of Londonium");
  assertNoAppErrors(browserSignals);
});

test("Save as new preserves edits and leaves the source and Workflow alone", async ({
  app,
  browserSignals,
  page,
}) => {
  await app.gotoScenario(scenario);
  const before = await app.readProfiles();
  const workflow = await app.readWorkflow();
  const source = profileOf(before, "daily-v2");
  await openEditor(page, "Daily");
  await tile(page, "Temperature").click();
  await button(page, "Increase by 1 °C").click();
  await button(page, "Profile settings").click();
  await editText(page, "Edit notes", "Try a warmer fill.");
  await button(page, "Save as new").click();
  await expect(titleButton(page)).toHaveText("Daily copy");
  await expect(editor(page).getByText("Copy", { exact: true })).toBeVisible();
  await expect(button(page, "Save")).toBeEnabled();
  expect(await app.readProfiles()).toEqual(before);

  await page.reload();
  await expect(titleButton(page)).toHaveText("Daily copy");
  await button(page, "Save").click();
  await expect(messageStrip(page)).toHaveText("Save: nothing has changed");
  const after = await app.readProfiles();
  expect(after).toHaveLength(before.length + 1);
  expect(profileOf(after, source.id)).toEqual(source);
  expect(after.find((record) => record.profile.title === "Daily copy")).toMatchObject({
    metadata: {},
    parentId: source.id,
    visibility: "visible",
    profile: {
      ...withStep(source.profile, 0, { temperature: 93 }),
      title: "Daily copy",
      notes: "Try a warmer fill.",
    },
  });
  expect(await app.readWorkflow()).toEqual(workflow);
  assertNoAppErrors(browserSignals);
});

test("protects edits when switching between New, Duplicate and the original", async ({
  app,
  page,
}) => {
  await app.gotoScenario(scenario);
  await openEditor(page, "Daily");
  await editText(page, /^Edit title: /, "Morning");
  await button(page, "Library").click();
  await button(page, "Duplicate").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(
    "Morning has unsaved changes. Opening Daily copy discards them.",
  );
  await button(page, "Cancel").click();
  await button(page, "+ New").click();
  await expect(dialog).toContainText("Opening New profile discards them.");
  await button(page, "Discard and open").click();
  await editText(page, /^Edit title: /, "Evening");
  await button(page, "Library").click();
  await libraryRow(page, "Daily").click();
  await button(page, "Duplicate").click();
  await expect(dialog).toContainText("Evening has unsaved changes.");
  await button(page, "Discard and open").click();
  await editText(page, /^Edit title: /, "Weekend");
  await button(page, "Library").click();
  await button(page, "Edit").click();
  await expect(dialog).toContainText("Weekend has unsaved changes. Opening Daily discards them.");
  await button(page, "Discard and open").click();
  await expect(titleButton(page)).toHaveText("Daily");
});
