# Shot matching in the simulator

A delayed upload belongs to the bag confirmed when brewing began. This is a simulation. The production skin has no matching adapter and makes no Visualizer requests for this feature.

## Identity

The fake Bridge snapshots the [shared selection](shared-bags.md) and workflow on entry to espresso. The same simulated extraction collects telemetry and gets a local ID on save. Five seconds of espresso telemetry qualify. Bridge applies its upload settings separately. Without a confirmed personal bag the ordinary upload proceeds unchanged.

The test holds the upload events so History shows pending matches. Each [Bridge upload event](https://github.com/decentespresso/decaid/blob/07b61bd2220908d2f201cf8c101f665f6ccb8b05/assets/plugins/visualizer.reaplugin/plugin.js#L324-L373) supplies a local `shotId` and a remote `visualizerId`. A missing ID leaves the match pending. The matcher checks the pair against the simulated uploader's receipt. It never consults the latest Shot, timestamps or the current active bag. A [back-sync event](https://github.com/decentespresso/decaid/blob/07b61bd2220908d2f201cf8c101f665f6ccb8b05/assets/plugins/visualizer.reaplugin/plugin.js#L1228) can recheck a known pair without writing.

## Verification and limits

The simulator reads the [exact Shot](https://github.com/miharekar/visualizer/blob/6f3a782aa11be017184f5c6601e1bd93f5db99b9/openapi.yaml#L275-L363). Only a known empty or automatically assigned link can change. A correct link needs no write. A manual edit or uncertain origin requires review. The only update is a JSON PATCH with `Accept: application/json` and `{"shot":{"coffee_bag_id":"<personal bag UUID>"}}`. Both the response and a separate read must confirm the Shot and bag. [Visualizer requires premium and coffee management](https://github.com/miharekar/visualizer/blob/6f3a782aa11be017184f5c6601e1bd93f5db99b9/openapi.yaml#L1626-L1629).

The simulated receipt, change origin, atomic check against a manual edit and History status are fixture data. The documented Shot response does not establish who picked a bag. The plugin can [stamp a local Shot](https://github.com/decentespresso/decaid/blob/07b61bd2220908d2f201cf8c101f665f6ccb8b05/assets/plugins/visualizer.reaplugin/plugin.js#L603-L627), but that stamp alone cannot authorize an overwrite. A production integration still needs a durable extraction-to-Shot binding, authenticated account and machine scope, reliable event delivery, and protection against concurrent edits. Installed Bridge support and account access remain unverified. Simulation state resets when the fake Bridge restarts or reloads a scenario.

Run `pnpm exec vitest run tests/gateway/shot-matches.test.ts` and `CI=1 PLAYWRIGHT_REAL_GATEWAY_URL='' pnpm exec playwright test tests/browser/shot-matches.spec.ts --project=tablet-7-landscape --retries=0 --trace on`. Open **Shots** and refresh after delivering events. Only the loopback development fixture displays the match status.
