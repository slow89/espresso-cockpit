# Shot matching in the simulator

A delayed upload belongs to the bag confirmed when brewing began. This is a simulation. The production skin has no matching adapter and makes no Visualizer requests for this feature.

## Identity

The fake Bridge snapshots the [shared selection](shared-bags.md) and workflow on entry to espresso. The same simulated extraction collects telemetry and gets a local ID on save. Five seconds of total espresso telemetry qualify for a local save. The simulated [Visualizer plugin](https://github.com/decentespresso/decaid/blob/07b61bd2220908d2f201cf8c101f665f6ccb8b05/assets/plugins/visualizer.reaplugin/plugin.js#L163-L181) measures only the first uninterrupted run of preinfusion and pouring by machine timestamp. Only that run uploads if it meets the configured minimum. A shorter extraction stays in History without a pending match. Without a confirmed personal bag the ordinary upload proceeds unchanged.

The test holds the upload events so History shows pending matches. Each [Bridge upload event](https://github.com/decentespresso/decaid/blob/07b61bd2220908d2f201cf8c101f665f6ccb8b05/assets/plugins/visualizer.reaplugin/plugin.js#L324-L373) supplies a local `shotId` and a remote `visualizerId`. A missing ID leaves the match pending. The matcher checks the pair against the simulated uploader's receipt. It never consults the latest Shot, timestamps or the current active bag. A [back-sync event](https://github.com/decentespresso/decaid/blob/07b61bd2220908d2f201cf8c101f665f6ccb8b05/assets/plugins/visualizer.reaplugin/plugin.js#L1228) can recheck a known pair without writing.

## Verification and limits

The simulator reads the [exact Shot](https://github.com/miharekar/visualizer/blob/6f3a782aa11be017184f5c6601e1bd93f5db99b9/openapi.yaml#L275-L363). Only a known empty or automatically assigned link can change. A linked Shot derives its roast level from the saved bag, including when the level is absent. A correct link needs no write. A manual edit or uncertain origin requires review. The only update is a JSON PATCH with `Accept: application/json` and `{"shot":{"coffee_bag_id":"<personal bag UUID>"}}`. When the simulator receives a response, both the response and a separate read must confirm the Shot and bag. [Visualizer requires premium and coffee management](https://github.com/miharekar/visualizer/blob/6f3a782aa11be017184f5c6601e1bd93f5db99b9/openapi.yaml#L1626-L1629).

The simulated receipt, change origin, atomic check against a manual edit and History status are fixture data. The documented Shot response does not establish who picked a bag. The plugin can [stamp a local Shot](https://github.com/decentespresso/decaid/blob/07b61bd2220908d2f201cf8c101f665f6ccb8b05/assets/plugins/visualizer.reaplugin/plugin.js#L603-L627), but that stamp alone cannot authorize an overwrite. A production integration still needs a durable extraction-to-Shot binding, authenticated account and machine scope, reliable event delivery, and protection against concurrent edits. Installed Bridge support and account access remain unverified. By default, simulation state resets when the fake Bridge restarts. Reloading a scenario always resets the fixture.

Run `pnpm exec vitest run tests/gateway/shot-matches.test.ts` and `CI=1 PLAYWRIGHT_REAL_GATEWAY_URL='' pnpm exec playwright test tests/browser/shot-matches.spec.ts --project=tablet-7-landscape --retries=0 --trace on`. Open **Shots** after delivering events. Only the loopback development fixture displays the match status.

## Correct one Shot

Tap the coffee or **Assign bag** on the Post-Shot Summary or in **Shots**. The picker uses shared activation and assignment recency. Selecting a bag changes only the Shot link. **Make active** remains on Coffee bags.

The simulator gives each extraction a UUID on the machine stream. A correction waits on that UUID until local persistence and a matching upload receipt. The Bridge checks the version displayed when the picker opened and the simulator checks the remote revision on write. Only the originating tab sees **Undo** while the edit remains current. Clearing a link requires an explicit null from both the update and the readback. Replay cannot retry a failed manual change.

Run `CI=1 PLAYWRIGHT_REAL_GATEWAY_URL='' pnpm exec playwright test tests/browser/shot-correction.spec.ts --project=tablet-7-landscape --retries=0 --trace on` with the fake Bridge. The extraction ID, compare-and-swap support and explicit clear response are simulation contracts. Live support remains unverified.

## Recover pending assignments

After the fake Bridge verifies an upload ID, History shows **Pending sync** during a bag service outage. A correction or Undo replaces the pending choice for that Shot. The phone can close. One timer in the fake Bridge resumes eligible assignments when the service returns. It never retries the Shot upload.

The restart control rebuilds the matcher from a copy of its saved records while the fake Visualizer stays alive. A lost PATCH response leaves the attempt pending. The matcher reads the exact Shot and checks its bag and simulated revision before confirming the change. A newer choice still takes precedence. A conflicting manual edit stays in Visualizer for review.

Run `pnpm exec vitest run tests/gateway/shot-restart.test.ts` for a real process restart. Each case starts a fake Bridge on its own loopback port with a temporary `--shot-fixture` directory. The Bridge saves the local Shot, scope, choice, version and attempt before the PATCH. The fake Visualizer writes its own records and request log separately.

Before acknowledging a settings change, the fake Bridge saves the upload switch, minimum duration and whether the simulated username and password are present. It restores these before starting the sync timer. Present fields use the fixture's synthetic values. The checkpoint stores no credential values. Missing or invalid eligibility data leaves uploads off.

With uploads off or either credential missing, a queued correction waits and new Shots stay local. Re-enabling uploads resumes the correction for its original Shot. The duration minimum applies to new uploads. Lowering it never uploads a previously excluded Shot.

The lost-response test pauses the first process's timer, drops the successful response and kills the process before readback. It can edit the remote Shot while the Bridge is down. The new process reads that Shot with no app clients open. Only a newer local choice without a conflicting edit needs another PATCH. Undo requires an explicit null. The test removes its directory on exit.

This covers saved simulated Shots. It establishes no production storage format, power-loss guarantee or installed Bridge support.
