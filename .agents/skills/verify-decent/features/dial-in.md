# Try and revert a recipe

Try a change for the next shot without saving over the recipe.

## Sub-features

- **Resume**. Resume the loaded draft and try it.
- **Revert**. Discard an extra edit and restore the saved temperature.

## How to get to it (user POV)

Open House in the Library. Increase **Temperature**. Return to **Library**, choose **Resume**, then **Use for next shot**. Increase again and discard. Return through **Edit loaded** and choose **Revert to saved**.

## Driving it with Playwright

Preconditions: The [spec](../../../../tests/browser/profile-dial-in.spec.ts) loads `workflows-differs` at `/workflows`.

```bash
pnpm exec playwright test tests/browser/profile-dial-in.spec.ts --project=tablet-7-landscape --grep 'edits the loaded copy from both entries' --trace on --retries=0
```

- **Resume**. Expect 93 °C initially, 94 °C for the trial and after discard, then 92 °C after revert.
- **Revert**. Expect exactly two Workflow writes and unchanged profile records.

## Gotchas

The loaded and saved recipes differ at the start. Discard and revert have different targets.
