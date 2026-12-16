---
name: verify-decent
description: Verify Decent Espresso Cockpit profile changes in the tablet UI with Playwright and the simulated Streamline Bridge. Use for regression checks, reproductions, and visual proof before review.
---

# Verify Decent

Choose the affected journeys in the [feature map](features/README.md). Run from a clean, isolated checkout in one Bash shell. Never use a real Bridge, deploy, or update snapshots during this pass.

## Launch

Use Node 22 and pnpm 10 as in [CI](../../../.github/workflows/ci.yml). Start with no local environment files. Keep ports 4173 and 18080 exclusive to this run.

```bash
export PLAYWRIGHT_REAL_GATEWAY_URL='' CI=1
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
```

[Playwright](../../../playwright.config.ts) starts Vite on 127.0.0.1:4173 and the fake Bridge on 127.0.0.1:18080 for each test command. CI mode refuses existing servers. Never share a running pair. Each scenario replaces the Bridge state.

## Doctor

Check the revision and test selection before driving the UI.

```bash
git rev-parse HEAD
pnpm exec playwright test --project=tablet-7-landscape --grep 'duplicates a Bundled Profile' --list --reporter=line
```

Expect one test in `profile-creation.spec.ts`. During startup, Playwright checks both URLs below. If a run stalls, check only your pair from another shell.

```bash
curl -fsS http://127.0.0.1:4173/ | grep '<title>Espresso Cockpit</title>'
curl -fsS http://127.0.0.1:18080/__control/state
```

The fresh Bridge reports `dashboard-idle`. After the copy test loads `profile-editor`, the Library must show Londonium. A responding port alone cannot prove readiness.

If the host blocks the tsx CLI socket with `EPERM`, use a dedicated environment with both ports free. Start the same Bridge directly in this shell. Leave Vite to Playwright. Local mode can reuse servers and compares snapshots exactly.

```bash
unset CI
node --import tsx tests/gateway/server.ts --host 127.0.0.1 --port 18080 &
bridge=$!
trap 'kill "$bridge" 2>/dev/null || true; wait "$bridge" || true' EXIT
```

Confirm the listening message, `kill -0 "$bridge"`, and the Bridge check above before continuing. Stop if either port belonged to someone else.

## Drive

For an agent smoke pass, run `pnpm test:agent`. For the PR gate, run `pnpm check`, which includes smoke tests. Inspect `output/testing/latest.json` after each run. Preserve failures before rerunning a narrower case.

Run this focused proof on the 1024×600 touch project. Substitute the spec and title from the map for other journeys.

```bash
mkdir -p output
proof=$(mktemp -d "$PWD/output/verify-decent.XXXXXXXX")
git rev-parse HEAD > "$proof/commit.txt"
pnpm exec playwright test tests/browser/profile-creation.spec.ts \
  --project=tablet-7-landscape --grep 'duplicates a Bundled Profile' \
  --trace on --retries=0 --output="$proof/results" &&
  cp output/testing/latest.json "$proof/report.json"
```

The [fixture](../../../tests/browser/fixtures.ts) seeds the fake Bridge. Drive **Duplicate**, **Temperature**, **Increase by 1 °C**, **Save**, and **Library** through the existing spec. Use Bridge reads to check the saved copy and unchanged source. Never substitute a control request for a user action.

## Evidence

On failure, save the command output and any fresh failure artifacts. Never substitute an earlier report. On success, read `"$proof/report.json"` before another run overwrites the live report. Require the requested title, project, route, scenario, passing status, and no unexpected console or network errors. Flag retries and skipped tests. Report missing evidence as inconclusive.

Inspect the trace at `tracePath` with `pnpm exec playwright show-trace` and the PNG at `screenshotPaths[0]`. Check the action and its result. For the copy, confirm the 93 °C edit and the selected **Londonium copy** with **Copy of Londonium**. Check that the app used only the local Bridge. Show Stephen the screenshot or recording before approval.

## Cleanup

Playwright stops the servers it starts, including on failure. For the manual fallback, exit the owning shell to run its trap. Never kill by process name. Check that both owned listeners closed. Keep the proof directory outside Playwright's default results, even on failure. Reopen the PNG and trace after teardown and report their paths and the tested SHA.

## Real tablet gate

[Issue 47](../../../.scratch/profile-authoring/issues/17-tablet-pass.md) requires a separate operator pass on Decaid 0.8.8 or newer. It covers real writes, restart and sleep persistence, a shot, and touch accuracy. Simulated results leave this gate open.
