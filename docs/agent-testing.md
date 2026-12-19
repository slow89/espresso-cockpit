# Agent Testing

Run the smallest browser pack first:

```bash
pnpm test:browser:smoke
```

For agent-driven runs, prefer:

```bash
pnpm test:agent
```

That writes a machine-readable summary to `output/testing/latest.json` and stores Playwright artifacts under `output/playwright/`.

## Landscape Brew rows

Run `pnpm check` before opening a PR. After the build, `node scripts/check-brew-css.mjs` checks the shipped Brew styles for layout features newer than Android WebView 91. Keep a base `.brew-row` rule outside `@supports`. The checker rejects unsupported selectors and sizing features even inside feature queries. One unsupported selector such as `:has()` invalidates a whole comma-separated rule.

The smoke test uses Chromium with a coarse pointer and simulates rejection of `:has()`. It checks six full-width rows, separate text and tap targets, and a 48×48 CSS pixel minimum across 768–1280 px viewports, 460–540 px constrained panels and 100–200% text. To repeat just the layout check, run `pnpm exec playwright test tests/browser/brew-rows.spec.ts --project=tablet-7-landscape --retries=0`. Device verification is separate.

## Agent workflow

1. Start with `pnpm test:agent`.
2. Read `output/testing/latest.json`.
3. Retry only the failed test or project instead of the entire suite.
4. Use Playwright MCP only after the scripted suite fails and you need exploratory follow-up.

Useful reruns:

```bash
# one project
pnpm exec playwright test --project=tablet-sm-portrait

# one spec file
pnpm exec playwright test tests/browser/dashboard.spec.ts

# one titled test
pnpm exec playwright test --grep "shot workspace"
```

## Suites

- `pnpm test:browser:smoke`: tablet portrait smoke gate for PRs and quick local iteration
- `pnpm test:browser:full`: all configured viewports and the full fake-gateway suite
- `pnpm test:browser:real`: optional real-gateway smoke when `PLAYWRIGHT_REAL_GATEWAY_URL` is set

## Decaid compatibility smoke

Run `pnpm test:decaid` manually in a clean Linux x64 checkout. This runs separately from `pnpm check` and the fake browser suites, which clear `PLAYWRIGHT_REAL_GATEWAY_URL`. Only `pnpm test:browser:real` opts into a configured gateway.

Use Node 22, pnpm 10 and a merged-/usr Debian host with unprivileged user and network namespaces, Bubblewrap, util-linux, net-tools, curl, Xvfb, xauth, GTK 3, libsecret and Mesa software rendering. Install dependencies with `pnpm install --frozen-lockfile` and `pnpm exec playwright install --with-deps chromium`. The launcher expects Playwright's default Linux cache or an absolute `PLAYWRIGHT_BROWSERS_PATH`.

The [launcher](../scripts/test-decaid.sh) checks the SHA-256 of the [v0.9.5 Linux release](https://github.com/decentespresso/decaid/releases/tag/v0.9.5) and its startup version and commit against [6b7d11b9](https://github.com/decentespresso/decaid/tree/6b7d11b99594198d3a6f699f687684930e38dc3d). It runs Decaid and Chromium together with only loopback, a fresh temporary home, no host devices, BLE disabled and no account. It fails if isolation cannot start. Never run the inner test against a standalone gateway.

Decaid serves the production build through its port 3000 redirect. The [test](../tests/decaid/smoke.ts) enables the simulated DE1 and scale through [settings](https://github.com/decentespresso/decaid/blob/v0.9.5/assets/api/rest_v1.yml), checks the browser origin and workflow response, disconnects MockScale and waits for Cockpit to reconnect it. The [scale stream](https://github.com/decentespresso/decaid/blob/v0.9.5/assets/api/websocket_v1.yml) must deliver both status changes and resume weight frames on the original socket. The test previews Londonium while Default stays loaded. Find the startup log, test output and screenshots in the printed `output/decaid.*` directory.

The v0.8.8 tablet baseline remains unsupported by this smoke. It makes no claim about that version, profile writes, persistence or real hardware. Offline update checks and Wi-Fi discovery may log errors in isolation. The test does not depend on `/api/v1/info`, which can wait for system D-Bus.

## Fake gateway controls

The browser suite drives `tests/gateway/server.ts`, which exposes:

- `POST /__control/reset`
- `POST /__control/load-scenario`
- `POST /__control/advance-step`
- `GET /__control/state`

Browser tests use those endpoints to stay black-box from the app’s point of view while still getting deterministic REST and WebSocket behavior.
