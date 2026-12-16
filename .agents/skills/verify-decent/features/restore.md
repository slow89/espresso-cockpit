# Restore a bundled original

Choose which version returns to the Library.

## Sub-features

- **Compare**. Read the changes before going back.
- **Restore**. Restore the original and keep the revision hidden.

## How to get to it (user POV)

Select **Blooming**. Choose **More profile actions**, **Delete**, **Removed (3)**, then **History**. Choose **Bundled original**, **Going back changes**, and **Restore this version**.

## Driving it with Playwright

Preconditions: The [spec](../../../../tests/browser/profile-restore-version.spec.ts) loads `workflows-history` at `/workflows`.

```bash
pnpm exec playwright test tests/browser/profile-restore-version.spec.ts --project=tablet-7-landscape --grep 'deleting a Revision and restoring' --trace on --retries=0
```

- **Compare**. Check the notes preview and selected Blooming row.
- **Restore**. Read back `bundled-blooming` as visible and `blooming-revision` as hidden. Expect the unchanged Workflow and **Removed (2)**.

## Gotchas

The plain **Restore** action restores the removed selection. Use the version action inside History for this check.
