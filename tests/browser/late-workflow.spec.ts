import { brew } from "./brew-simulator";
import { assertNoAppErrors, expect, test } from "./fixtures";

test.beforeEach(async ({ page }, info) => {
  test.skip(info.project.name !== "tablet-7-landscape");
  test.skip(Boolean(process.env.PLAYWRIGHT_REAL_GATEWAY_URL), "Synthetic Bridge only");
  const machine = page.waitForEvent("websocket", (socket) =>
    socket.url().endsWith("/ws/v1/machine/snapshot"),
  );
  const started = machine.then((socket) =>
    socket.waitForEvent("framereceived", ({ payload }) =>
      String(payload).includes("preparingForShot"),
    ),
  );
  await page.route("**/api/v1/workflow", async (route) => {
    await started;
    await route.continue();
  });
});

test("retains shot facts when Workflow arrives during extraction", async ({
  app,
  browserSignals,
  page,
}) => {
  await app.gotoScenario({ scenarioId: "dashboard-post-shot-summary" });
  await app.advanceStep();
  await expect(page.getByTestId("dashboard-tablet-shot-workspace")).toBeVisible();
  await app.advanceStep();
  await expect(page.getByText("18.6 g").first()).toBeVisible();
  await app.advanceStep();
  await app.advanceStep();
  const summary = page.getByTestId("dashboard-tablet-post-shot-summary");
  await expect(summary).toBeVisible();
  await expect(summary.getByText("Saved · Unknown")).toBeVisible();
  for (const fact of ["House", "Red Brick", "target 36 g", "-17.4 g", "1:1.0", "target 1:2.0"]) {
    await expect(summary.getByText(fact, { exact: true })).toBeVisible();
  }
  assertNoAppErrors(browserSignals);
});

test("shows saved grind even if Workflow arrives after the shot starts", async ({
  app,
  page,
  context,
  browserSignals,
  request,
}) => {
  await app.gotoScenario({ route: "/?dev=true", scenarioId: "dashboard-idle" });
  const peer = await context.newPage();
  await peer.goto(page.url());
  await expect(peer.getByLabel("Grind setting")).toHaveValue("5.2");
  await brew(peer, request, 6500, false);
  await peer.close();
  const summary = page.getByTestId("dashboard-tablet-post-shot-summary");
  await expect(summary.getByText("Saved · 5.2")).toBeVisible();
  assertNoAppErrors(browserSignals);
});
