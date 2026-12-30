import { assertNoAppErrors, expect, test } from "./fixtures";

test("@smoke keeps seven landscape Brew rows usable without :has() on WebView 91", async ({
  app,
  browserSignals,
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "tablet-7-landscape");
  await app.gotoScenario({ route: "/", scenarioId: "dashboard-idle" });
  const board = page.getByTestId("dashboard-tablet-prep-board");
  await expect(board.getByRole("group")).toHaveCount(7);
  await board.getByRole("button", { name: "200ml" }).tap();
  await expect.poll(async () => (await app.readWorkflow()).hotWaterData?.volume).toBe(200);

  await expect(board.getByText("200ml", { exact: true })).toHaveCount(2);

  // Simulate selector rejection in WebView 91, including @supports and mixed lists.
  await page.evaluate(() => {
    const sheets = [...document.querySelectorAll("style")].filter((style) =>
      style.textContent?.includes(".brew-row"),
    );
    if (!sheets.length) throw new Error("Missing Brew stylesheet");
    for (const style of sheets) {
      style.textContent = style.textContent!.replaceAll(":has(", ":unsupported-in-webview(");
    }
  });

  for (const [width, height, scale, available] of [
    [1024, 600, 1, 1024],
    [1280, 800, 1.3, 1280],
    [800, 480, 1.5, 800],
    [768, 480, 2, 768],
    [1024, 600, 1, 540],
    [1024, 600, 1.5, 460],
  ]) {
    await page.setViewportSize({ width, height });
    const problems = await board.evaluate(
      (root, { scale, available }) => {
        const controls = root.querySelector<HTMLElement>(".brew-controls")!;
        controls.style.maxWidth = available + "px";
        const labels = [...controls.querySelectorAll<HTMLElement>("p, button")];
        for (const label of labels) label.style.fontSize = "";
        const sizes = labels.map((label) => parseFloat(getComputedStyle(label).fontSize));
        labels.forEach((label, i) => (label.style.fontSize = sizes[i] * scale + "px"));

        const errors: string[] = [];
        if (controls.scrollWidth > controls.clientWidth) errors.push("horizontal scroll");
        const style = getComputedStyle(controls);
        const width =
          controls.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        let bottom = -Infinity;
        for (const row of controls.querySelectorAll('[role="group"]')) {
          const box = row.getBoundingClientRect();
          if (box.top < bottom) errors.push(row.ariaLabel + " overlaps a previous row");
          bottom = box.bottom;
          if (Math.abs(box.width - width) > 1) errors.push(row.ariaLabel + " is not full width");
        }
        const buttons = [...controls.querySelectorAll<HTMLElement>("button, input")];
        const targets = buttons.map((button) => button.getBoundingClientRect());
        if (targets.length !== 39) errors.push("missing controls");
        const overlaps = (a: DOMRect, b: DOMRect) =>
          a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
        for (const [i, box] of targets.entries()) {
          const name = buttons[i].ariaLabel || buttons[i].textContent;
          if (Math.min(box.width, box.height) < 48) errors.push(name + " too small");
          if (targets.slice(i + 1).some((other) => overlaps(box, other)))
            errors.push(name + " overlaps another button");
        }

        // A zero-width grid cell can still paint text over its neighbours.
        const range = document.createRange();
        for (const label of labels) {
          range.selectNodeContents(label);
          for (const rect of range.getClientRects()) {
            targets.forEach((box, i) => {
              if (buttons[i] === label && (rect.left < box.left || rect.right > box.right)) {
                errors.push(label.textContent + " extends beyond its preset");
              } else if (buttons[i] !== label && overlaps(rect, box)) {
                errors.push(
                  label.textContent +
                    " overlaps " +
                    (buttons[i].ariaLabel || buttons[i].textContent),
                );
              }
            });
          }
        }
        return errors;
      },
      { scale, available },
    );
    expect
      .soft(problems, `${width}×${height}, ${available}px available, ${scale}× text`)
      .toEqual([]);
  }
  await board.getByRole("button", { name: "150ml" }).tap();
  await expect.poll(async () => (await app.readWorkflow()).hotWaterData?.volume).toBe(150);
  assertNoAppErrors(browserSignals);
});
