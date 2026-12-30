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

The installer targets [Decaid v0.9.5](https://github.com/decentespresso/decaid/blob/6b7d11b99594198d3a6f699f687684930e38dc3d/assets/api/rest_v1.yml#L5853-L5877). It stops if it sees the separate `manifestId` field used for [side-by-side installations](https://github.com/decentespresso/decaid/blob/36b1f74d9da652fb7a390f9b77b0af7ccbb52de6/assets/api/rest_v1.yml#L11196-L11222). Use the direct Bridge origin. The script rejects redirects on every request.

An empty skin list cannot identify the skin API. In that case the script also checks `GET /api/v1/info` and requires version `0.9.5` and the exact release commit. An unknown or mismatched build stops before installation. For a nonempty list the script checks the reported skin IDs and metadata. These checks depend on accurate Bridge replies. They cannot detect a server that hides its API differences or changes between requests.

Before packaging, the script waits up to 15 seconds for the initial `GET /api/v1/webui/skins`. It makes at most 15 attempts, each lasting up to three seconds. It waits one second before retrying a connection failure or timeout. An HTTP error stops the deployment. A 401 or 403 means the Bridge refused access.

Choose a stable hostname and a dedicated port. Updates must match the installed skin's exact `reaMetadata.sourceUrl`. If the port is busy, free it and retry. For a source conflict, check `SKIN_DEPLOY_HOST` and `SKIN_DEPLOY_PORT` against the original URL. The script never changes ports, migrates a source, or removes a skin.

Before setting the default, the script requires the v0.9.5 install response with `success: true` and the exact archive URL. It checks the installed ID, stamped version and source URL again. Duplicate IDs and conflicting sources stop the deployment. After the change, the script reads the default back. The ID and stamped version must match. If the Bridge also reports `reaMetadata.skinId` or `reaMetadata.sourceUrl`, each must match the installation.

The installer accepts plain JSON, gzip, deflate and Brotli. It limits JSON responses to 4 MiB on the wire and after each of up to five decoding steps. This limit does not apply to the skin archive.

The script never retries an install or default change, including after HTTP 421. If a response is lost or a later check fails, inspect the installed and default skins before trying again. Changes may already have taken effect.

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
