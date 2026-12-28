import {
  assertBottomNavReachable,
  assertNoAppErrors,
  assertNoCriticalOverflow,
  expect,
  test,
} from "./fixtures";

test.describe("history", () => {
  function isTabletProject(projectName: string) {
    return (
      projectName === "tablet-7-landscape" ||
      projectName === "tablet-sm-portrait" ||
      projectName === "tablet-sm-landscape"
    );
  }

  test("@smoke renders the latest shot detail and supports refresh", async ({
    app,
    browserSignals,
    page,
  }, testInfo) => {
    await app.gotoScenario({
      route: "/history",
      scenarioId: "history-default",
    });

    await expect(page.getByLabel("espresso telemetry monitor")).toBeVisible();
    await page.getByRole("button", { name: "Refresh shot history" }).click();
    await expect(page.getByText("Shot archive")).toBeVisible();
    await assertBottomNavReachable(page);
    await assertNoCriticalOverflow(page);
    assertNoAppErrors(browserSignals);

    if (isTabletProject(testInfo.project.name)) {
      await expect(page).toHaveScreenshot("history-detail.png");
    }
  });

  test("keeps the chart and shot summary side by side on landscape tablets", async ({
    app,
    browserSignals,
    page,
  }, testInfo) => {
    test.skip(
      !isTabletProject(testInfo.project.name) || !testInfo.project.name.endsWith("landscape"),
    );

    await app.gotoScenario({ scenarioId: "history-default" });
    await page.getByRole("link", { name: "Shots", exact: true }).tap();
    await expect(page).toHaveURL(/\/history$/);

    const chart = page.getByLabel("espresso telemetry monitor");
    const yieldValue = page.getByText("36.4 g", { exact: true });
    await expect(chart).toBeInViewport({ ratio: 1 });
    await expect(yieldValue).toBeInViewport({ ratio: 1 });
    const chartBox = await chart.boundingBox();
    const yieldBox = await yieldValue.boundingBox();
    expect(yieldBox!.x + yieldBox!.width).toBeLessThan(chartBox!.x);
    expect(chartBox!.height).toBeGreaterThan(page.viewportSize()!.height / 2);

    const ratio = page.getByText("Target ratio", { exact: true });
    await ratio.scrollIntoViewIfNeeded();
    await expect(ratio).toBeInViewport();
    await page.getByRole("button", { name: /Sweet Bloom/ }).tap();
    await expect(page).toHaveURL(/shotId=shot-2/);
    await expect(chart).toBeInViewport({ ratio: 1 });
    assertNoAppErrors(browserSignals);
  });

  test("recovers when the requested shot id is no longer in history", async ({
    app,
    browserSignals,
    page,
  }) => {
    await app.gotoScenario({
      route: "/history?shotId=missing-shot",
      scenarioId: "history-selected-missing",
    });

    await expect(page.getByText("Shot not found")).toBeVisible();
    await page.getByRole("button", { name: "Show latest" }).click();
    await expect(page.getByLabel("espresso telemetry monitor")).toBeVisible();
    assertNoAppErrors(browserSignals);
  });

  test("surfaces shot-detail API failures without hiding the rest of the route", async ({
    app,
    browserSignals,
    page,
  }) => {
    await app.gotoScenario({
      route: "/history?shotId=shot-2",
      scenarioId: "history-missing-shot-detail",
    });

    await expect(page.getByText("Unable to load shot")).toBeVisible();
    assertNoAppErrors(browserSignals, {
      allowedConsoleSources: ["/api/v1/shots/shot-2"],
      allowedStatusPaths: ["/api/v1/shots/shot-2"],
    });
  });

  test("shows the empty-state message when no shots have been synced", async ({
    app,
    browserSignals,
    page,
  }) => {
    await app.gotoScenario({
      route: "/history",
      scenarioId: "history-empty",
    });

    await expect(page.getByText("No shots synced yet.")).toBeVisible();
    assertNoAppErrors(browserSignals);
  });
});
