import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { expect, onTestFinished, test } from "vitest";

function check(css) {
  const cwd = mkdtempSync(join(tmpdir(), "brew-css-"));
  onTestFinished(() => rmSync(cwd, { recursive: true, force: true }));
  const assets = join(cwd, "dist", "assets");
  mkdirSync(assets, { recursive: true });
  writeFileSync(join(assets, "dashboard.css"), css);
  return spawnSync(process.execPath, [resolve("scripts/check-brew-css.mjs")], {
    cwd,
    encoding: "utf8",
  });
}

const base = ".brew-row { display: flex }";
const mixed = ".brew-section, header:has(.title) { display: contents }";

test.each([
  ["unguarded", mixed],
  ["unrelated condition", `@supports (display: grid) { ${mixed} }`],
  ["negated condition", `@supports not selector(:has(*)) { ${mixed} }`],
  ["affirmative condition", `@supports selector(:has(*)) { ${mixed} }`],
])("rejects a mixed Brew selector list with :has() (%s)", (_, css) => {
  const result = check(base + css);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("unsupported selector");
});

test("a grid feature query cannot hide subgrid in Brew", () => {
  const result = check(
    base + "@supports (display: grid) { .brew-step { grid-template-columns: subgrid } }",
  );
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("unsupported sizing");
});

test("a conditional row alone cannot serve as the base layout", () => {
  const result = check(`@supports (display: grid) { ${base} }`);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("Missing base .brew-row");
});

test("accepts a base layout with compatible enhancements and ignores non-Brew selectors", () => {
  const result = check(`${base}
    @supports (display: grid) { .brew-row { display: grid } }
    header:has(.title) { display: contents }`);
  expect(result.status, result.stderr).toBe(0);
});
