# Save a copy of a bundled profile

Create a separate recipe while preserving the bundled original.

## Sub-features

- **Title**. Block a rename alone and a conflicting title.
- **Save**. Save the changed recipe as a child.

## How to get to it (user POV)

Select **Londonium** in **Library**. Tap **Duplicate**. Open **Temperature**, then **Increase by 1 °C**. Save and return to **Library**.

## Driving it with Playwright

Preconditions: The [spec](../../../../tests/browser/profile-creation.spec.ts) loads `profile-editor` at `/workflows`.

```bash
pnpm exec playwright test tests/browser/profile-creation.spec.ts --project=tablet-7-landscape --grep 'duplicates a Bundled Profile' --trace on --retries=0
```

- **Title**. A rename alone keeps **Save** disabled. After the temperature change, try the conflicting title LONDONIUM. Discard changes, increase again, then save.
- **Save**. Expect one new visible child of `bundled-londonium` with step one at 93 °C. Check the source is unchanged and **Londonium copy** is selected.

## Gotchas

Discard resets the temperature too. A missing Londonium row means the seed failed. Do not use another source.
