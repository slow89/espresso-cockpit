# Shared bag selection

Open **Coffee bags** in the Brew header. On the tablet, the QR code opens the same picker on a phone. The link uses the [Bridge LAN address](https://github.com/decentespresso/decaid/blob/07b61bd2220908d2f201cf8c101f665f6ccb8b05/assets/api/rest_v1.yml#L7426-L7428) and [stable skin entry port](https://github.com/decentespresso/decaid/blob/07b61bd2220908d2f201cf8c101f665f6ccb8b05/assets/api/rest_v1.yml#L6360). It requires Cockpit as the default skin and local access to the Bridge API on port 8080. The phone uses the page host after the redirect. The bookmark carries only the picker flag.

## What needs Bridge support

Shared selection works against the simulated Bridge. The production build shows the limitation and leaves Brew available. Installed Bridge capabilities, Wi-Fi access, Visualizer permissions and durability across Bridge restarts remain unverified.

- [Bridge key-value writes](https://github.com/decentespresso/decaid/blob/07b61bd2220908d2f201cf8c101f665f6ccb8b05/assets/api/rest_v1.yml#L4280-L4335) cannot check the current account, extraction state and revision atomically. A separate Bridge change must own this decision alongside shot start.
- The [Visualizer upload plugin](https://github.com/decentespresso/decaid/blob/07b61bd2220908d2f201cf8c101f665f6ccb8b05/assets/plugins/visualizer.reaplugin/manifest.json#L58-L115) lacks a personal bag reader. An authorized integration must check access, page through [personal bags](https://github.com/miharekar/visualizer/blob/6f3a782aa11be017184f5c6601e1bd93f5db99b9/openapi.yaml#L628-L657), and resolve roasters and [roast dates](https://github.com/miharekar/visualizer/blob/6f3a782aa11be017184f5c6601e1bd93f5db99b9/openapi.yaml#L1786-L1805). Keep credentials on Bridge. Selecting an existing bag requires no Visualizer write.

## Contract under test

Bridge resolves the current machine and account and returns their opaque IDs, revision, extraction state, active ID and up to four recent distinct IDs. The picker displays these alongside the personal bag summaries. Missing permissions or storage return no personal data.

**Make active** submits the bag ID with the observed scope and revision. Bridge checks ownership, scope, revision and extraction at commit time. It stores the active ID and moves it to the front of the recent IDs in one operation. The client refreshes after the response. It never queues a switch. Shot start captures the committed ID or null and invalidates outstanding switches, even if they arrive after extraction ends.

Run `CI=1 PLAYWRIGHT_REAL_GATEWAY_URL='' pnpm exec playwright test tests/browser/bags.spec.ts --project=tablet-7-landscape --retries=0 --trace on`. Playwright enables the development adapter only for the loopback fake. The tests decode the QR, open a separate phone context, inspect the simulated Bridge records and compare the Visualizer fixtures before and after selection.
