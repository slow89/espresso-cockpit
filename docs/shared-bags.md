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

## Manual entry in the simulator

On the phone, choose **Add bag**. Roaster and coffee name are required. Leave the roast date blank for an undated bag. Only **Save & activate** submits. Cancel discards the in-memory draft. A failed bag save leaves the form open and reuses the personal roaster on retry.

The fake Bridge models the following parts of [Visualizer API 1.21.0](https://github.com/miharekar/visualizer/blob/6f3a782aa11be017184f5c6601e1bd93f5db99b9/openapi.yaml). Its loopback control routes are test fixtures. Cockpit makes no Visualizer requests.

- Resolve a personal roaster by name, ignoring case and extra whitespace. Create missing roasters with [`roaster.name`](https://github.com/miharekar/visualizer/blob/6f3a782aa11be017184f5c6601e1bd93f5db99b9/openapi.yaml#L1720-L1739).
- [Create a bag](https://github.com/miharekar/visualizer/blob/6f3a782aa11be017184f5c6601e1bd93f5db99b9/openapi.yaml#L1877-L1946) with `coffee_bag.roaster_id`, `name` and optional details. A matching roaster, name and roast date (including null) stops creation. Existing bags stay untouched. Varietal maps to `variety`, producer to `farmer`, printed notes to `tasting_notes` and personal notes to `notes`. The simulator stores plain text. Visualizer sanitizes HTML notes.
- A metadata write replaces all values. Merge partial inputs with the current values and send only configured fields. The simulator supplies a synthetic Lot field. If a field disappears, review its value before discarding it. The published API does not document discovery of configured bag fields.
- [Read the personal bag by UUID](https://github.com/miharekar/visualizer/blob/6f3a782aa11be017184f5c6601e1bd93f5db99b9/openapi.yaml#L698-L717) and check its roaster before requesting activation. If confirmation fails, **Retry activation** reads both the bag and the shared selection again. A newer choice blocks the retry even if it reverted to the earlier bag. Extraction locks switches. Reconnection never activates a bag automatically.

Production still needs a Bridge integration with authorized personal reads, premium write access, configured fields and atomic selection. The simulator cannot verify those permissions, network durability or installed hardware. Run `CI=1 PLAYWRIGHT_REAL_GATEWAY_URL='' pnpm exec playwright test tests/browser/manual-bags.spec.ts --project=tablet-7-landscape --retries=0 --trace on` to check both devices locally.

## Label photos in the simulator

On the phone, open **Add bag**. Use **Take photo** for the rear-camera hint or **Choose photo** for the file picker. The browser decides whether to offer the camera. Both inputs work without a live camera stream. If a file cannot be decoded, try JPEG, PNG or WebP up to 16 MB or continue by hand.

**Use Demo Vision in this browser** remembers only the opt-in. Each **Scan photo** sends one resized JPEG and extraction instructions to the loopback simulator. Demo Vision returns fixed front and back examples for synthetic testing. It does not perform OCR or use tablet Ask AI settings. Review uncertain readings, correct the varietal and try a second photo. Existing entries, including manual clears, take precedence. A date needs an explicit roast marker.

**Save & activate** submits only the primary image. A failed save keeps both photos for retry. Clearing photos, cancelling or saving releases the form’s temporary images. This makes no promise about provider retention. The picker refreshes temporary image links with the shared library.

Run `CI=1 PLAYWRIGHT_REAL_GATEWAY_URL='' pnpm exec playwright test tests/browser/label-bags.spec.ts --project=tablet-7-landscape --retries=0 --trace on`. This covers Chromium file selection in a phone viewport and a separate tablet context. Real iPhone capture over LAN HTTP, provider access and Visualizer uploads remain unverified.

## Another packet or a new roast

On the phone, **Make active** reuses a saved bag without a photo. Choose **New roast** beside a saved bag to copy editable coffee details and printed tasting notes into a fresh draft. Enter the roast date on the new packet. The previous date, personal notes, purchase details, metadata and photo stay with the original bag.

**Add bag** checks the same fields after typing or reviewing a scan. Case and extra spaces do not matter. A known date narrows the choices. For an unknown date, pick a saved roast or enter a new date. Similar names are suggestions. An archived bag can supply details for a new roast but cannot be activated. **Reuse roast** discards draft changes. **About shared edits** explains how editing a bag in Visualizer can affect its linked Shots. Cockpit makes no shared edits.

Run `CI=1 PLAYWRIGHT_REAL_GATEWAY_URL='' pnpm exec playwright test tests/browser/{manual-bags,label-bags,shot-matches}.spec.ts --project=tablet-7-landscape --retries=0 --trace on`. The simulator checks the two roast IDs and linked Shots independently.
