# Espresso Cockpit

Espresso Cockpit is a tablet skin for the Decent DE1. Set your dose and target yield, tune a profile one step at a time, and watch pressure, flow, and weight as you pull a shot. [Decaid](https://github.com/decentespresso/decaid) connects Cockpit to the machine and scale.

[Quick start](#quick-start) · [Tablet setup](#tablet-setup) · [Releases](https://github.com/slow89/espresso-cockpit/releases)

![Brew charts pressure, flow, weight, and temperature during a House shot with an 18 g dose and a 36 g target.](docs/screenshots/live-shot.png)

_All screenshots show Cockpit running against the simulated Bridge with fictional profiles and shot data._

## Create a profile and try it

In **Profiles**, choose **+ New** to start with one step, or **Duplicate** to adapt an existing profile. Select a step and drag the ruler to change its target. **Use for next shot** lets you try the draft before you save it.

![The Daily profile editor shows four steps with Rise selected and the target pressure set to 9.0 bar.](docs/screenshots/profile-editor.png)

## Compare revisions

When you save a change to a step, Cockpit keeps the previous version. Open **History** to see what changed or go back to an earlier recipe. In this example, the latest revision raised the temperature by 1 °C across all steps and increased the third step's pressure target from 8 to 8.5 bar.

![History for House shows three versions, a copy named House decaf, and the pressure, flow, and temperature curves.](docs/screenshots/profile-history.png)

## Review a shot

After a shot, compare the yield with your target and check where the pressure rose during the pour. Open **Shots** to revisit an earlier extraction.

![The post-shot summary shows the extraction curves alongside elapsed time, yield, brew ratio, and optional taste notes.](docs/screenshots/shot-review.png)

## Quick start

Use Node.js 22 and pnpm 10. To try Cockpit without a machine, clone the repository and start the simulated Bridge.

```bash
git clone https://github.com/slow89/espresso-cockpit.git
cd espresso-cockpit
pnpm install --frozen-lockfile
node --import tsx tests/gateway/server.ts
```

In a second terminal, run this command from the repository root.

```bash
VITE_BRIDGE_URL=http://localhost:18080 pnpm dev
```

Open the local URL that Vite prints. **Brew** should show the House profile. To try a shot, first confirm that **Advanced Bridge** in **Setup** points to `http://localhost:18080`. Cockpit remembers saved connections. Append `?dev=true` to the Vite URL and select **Start shot simulator**.

## Tablet setup

For a real DE1, install [Decaid](https://github.com/decentespresso/decaid/releases) and connect your machine there. Cockpit calls Decaid the **Bridge**. Run `pnpm dev` to use a local Bridge on port `8080`. To switch targets, open **Setup**, expand **Advanced Bridge**, enter the REST origin, and select **Save & reconnect**.

Cockpit disables profile editing when the [reported Bridge version](src/lib/profile-editing.ts) is below `0.8.0`. An unknown version leaves editing enabled. The [tablet test plan](.scratch/profile-authoring/issues/17-tablet-pass.md) calls for Decaid `0.8.8` or newer. Simulated tests do not establish compatibility with a particular tablet or Decaid release.

<details>
<summary>Install a development build on a tablet</summary>

The [deployment script](scripts/deploy-tablet-skin.mjs) installs Cockpit and changes the default skin. Use a trusted network. If you configure shot analysis, the archive can include its API key. Install `zip` on the development computer and set the following values in `.env` at the repository root. Replace the example hostnames with hosts the two devices can reach.

```dotenv
TABLET_GATEWAY_ORIGIN=http://tablet.example:8080
SKIN_DEPLOY_HOST=developer.example
SKIN_DEPLOY_PORT=9000
```

Only `TABLET_GATEWAY_ORIGIN` is required. Run `pnpm deploy:tablet` to build and serve a uniquely versioned archive. The script checks the installed skin, the default skin, and the active WebUI's `/manifest.json` against the packaged ID and version.

Keep the archive URL stable for updates. If the port is busy, the script tries another port. Decaid can reject the changed URL. Free the original port and retry. A failed check does not undo an install or a default change. The script never removes a skin.

</details>

## Verification

Stop the development server and simulated Bridge so Playwright can start its own servers.

```bash
pnpm exec playwright install chromium
pnpm check
```

`pnpm check` runs lint, formatting checks, unit and component tests, the production build, and browser smoke tests in portrait and landscape.

Run `pnpm test:browser:smoke` for just the browser checks. For profile changes, use [`$verify-decent`](.agents/skills/verify-decent/SKILL.md) to select the affected journeys and collect screenshots and traces. See the [browser testing guide](docs/agent-testing.md) for targeted reruns.

## Reference

- [How saving a profile creates a revision](docs/adr/0003-save-makes-a-profile-revision.md) and [how going back works](docs/adr/0004-going-back-swaps-visibility.md)
- [Release workflow](.github/workflows/release.yml) for publishing versioned skin archives to [GitHub Releases](https://github.com/slow89/espresso-cockpit/releases)
- [Decaid skin guide](https://github.com/decentespresso/decaid/blob/v0.9.5/doc/Skins.md) for the Bridge API and skin installation

Decaid is a separate project by Decent Espresso, licensed under the [GNU GPL v3 or later](https://github.com/decentespresso/decaid/blob/v0.9.5/LICENSE.txt).
