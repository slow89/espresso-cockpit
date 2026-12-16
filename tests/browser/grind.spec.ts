import { assertNoAppErrors, assertNoCriticalOverflow, expect, test } from "./fixtures";

const bridge = "http://127.0.0.1:18080";

for (const screen of ["tablet", "phone"]) {
  test.describe(screen, () => {
    const phone = screen === "phone";
    const viewport = phone ? { width: 390, height: 844 } : { width: 1024, height: 600 };
    test.use({ viewport, hasTouch: true, isMobile: true });

    test("logs grind without a bag and corrects only the previous shot", async ({
      app,
      browser,
      browserSignals,
      page,
      request,
    }, info) => {
      test.skip(
        Boolean(process.env.PLAYWRIGHT_REAL_GATEWAY_URL) ||
          info.project.name !== "tablet-7-landscape",
      );
      test.setTimeout(75_000);
      await app.gotoScenario({ route: "/?dev=true", scenarioId: "dashboard-grind" });
      const field = page.getByLabel("Grind setting", { exact: true });
      const summary = page.getByTestId("dashboard-tablet-post-shot-summary");
      const get = async (path: string) => (await request.get(bridge + path)).json();
      const readShot = (id: string) => get("/api/v1/shots/" + id);
      async function brew(value: string) {
        await page.getByRole("button", { name: "Start shot simulator" }).tap();
        await expect(page.getByTestId("dashboard-tablet-shot-workspace")).toBeVisible();
        await expect(summary.getByText("Grind · " + value)).toBeVisible({ timeout: 12000 });
        await expect(summary.getByRole("button", { name: "Correct grind" })).toBeVisible();
        return readShot((await get("/api/v1/shots/latest")).id);
      }
      async function enter(value: string) {
        await field.fill(value);
        await field.press("Enter");
        await expect
          .poll(async () => (await app.readWorkflow()).context?.grinderSetting ?? "")
          .toBe(value);
        await expect(field).toBeEnabled();
      }
      const done = summary.getByRole("button", { name: "Done" });
      await expect(field).toBeEnabled();
      await expect(field).toHaveValue("");
      await assertNoCriticalOverflow(page);
      await enter("2.3");
      const first = await brew("2.3");
      expect(first.workflow.context.grinderSetting).toBe("2.3");
      await done.tap();
      await page.getByRole("button", { name: "Increase grind" }).tap();
      await expect(field).toHaveValue("2.4");
      const second = await brew("2.4");
      expect(second.workflow.context.grinderSetting).toBe("2.4");
      expect(await readShot(first.id)).toEqual(first);
      const next = await app.readWorkflow();
      const uploads = (await get("/__control/state")).uploads;
      expect(
        uploads.map(
          (item: { app: { data: { settings: { grinder_setting: string } } } }) =>
            item.app.data.settings.grinder_setting,
        ),
      ).toEqual(["2.3", "2.4"]);
      await summary.getByRole("button", { name: "Correct grind" }).tap();
      await summary.getByLabel("Shot to correct").selectOption(first.id);
      const correction = summary.getByLabel("Corrected grind");
      await expect(correction).toHaveValue("2.3");
      await correction.fill("2.1");
      await summary.getByRole("button", { name: "Save shot" }).tap();
      await expect(summary.getByText(/Saved on Bridge/)).toBeVisible();
      await expect(correction).toHaveValue("2.1");
      await expect(summary.getByText("Grind · 2.4")).toBeVisible();
      const corrected = await readShot(first.id);
      expect(corrected).toEqual({
        ...first,
        workflow: {
          ...first.workflow,
          context: { ...first.workflow.context, grinderSetting: "2.1" },
        },
      });
      expect(await readShot(second.id)).toEqual(second);
      expect(await app.readWorkflow()).toEqual(next);
      await assertNoCriticalOverflow(page);
      await done.tap();
      await expect(field).toHaveValue("2.4");
      const peer = await browser.newContext({
        viewport: phone ? { width: 1024, height: 600 } : { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      });
      try {
        const other = await peer.newPage();
        await other.goto(new URL("/", page.url()).href);
        await expect(other.getByLabel("Grind setting")).toHaveValue("2.4");
      } finally {
        await peer.close();
      }
      await page.getByRole("button", { name: "Decrease grind" }).tap();
      await expect(field).toHaveValue("2.3");
      await enter("");
      const blank = await brew("Unknown");
      expect(blank.workflow.context.grinderSetting ?? null).toBeNull();
      expect((await get("/__control/state")).uploads[2].app.data.settings).not.toHaveProperty(
        "grinder_setting",
      );
      await info.attach("persisted-records", {
        body: JSON.stringify({ first, second, next, uploads, corrected, blank }),
        contentType: "application/json",
      });
      await summary.getByRole("button", { name: "Correct grind" }).tap();
      await correction.fill("2.0");
      await app.failNext({
        method: "PUT",
        path: "/api/v1/shots/" + blank.id,
        status: 200,
        body: blank,
      });
      await summary.getByRole("button", { name: "Save shot" }).tap();
      await expect(summary.getByRole("alert")).toContainText("Correction unresolved");
      expect(await readShot(blank.id)).toEqual(blank);
      await done.tap();
      await expect(field).toHaveValue("");
      assertNoAppErrors(browserSignals);
    });
  });
}
