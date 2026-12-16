import type { APIRequestContext, Page } from "@playwright/test";
import { expect } from "./fixtures";

const bridge = "http://127.0.0.1:18080";

export async function brew(
  page: Page,
  request: APIRequestContext,
  minimumMs = 6500,
  dismiss = true,
) {
  const response = page.waitForResponse(
    (r) => r.url().endsWith("/api/v1/machine/state/espresso") && r.request().method() === "PUT",
  );
  await page.getByRole("button", { name: "Start shot simulator" }).click();
  await expect(page.getByTestId("dashboard-tablet-shot-workspace")).toBeVisible();
  const timestamp = async () =>
    Date.parse((await (await request.get(bridge + "/api/v1/machine/state")).json()).timestamp);
  const start = Date.parse((await (await response).json()).timestamp);
  await expect
    .poll(async () => (await timestamp()) - start, { timeout: 12000, intervals: [100] })
    .toBeGreaterThanOrEqual(minimumMs);
  await page.getByRole("button", { name: "Stop shot simulator" }).click();
  const summary = page.getByTestId("dashboard-tablet-post-shot-summary");
  await expect(summary).toBeVisible();
  if (dismiss) await summary.getByRole("button", { name: "Done" }).click();
}
