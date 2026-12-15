# Browse and load a profile

Review a different profile before changing the next shot.

## Sub-features

- **Preview**. Preview Turbo while House stays loaded.
- **Load**. Use Turbo and check the rest of the Workflow.

## How to get to it (user POV)

Open **Library** with House loaded. Select **Turbo**, then tap **Use**.

## Driving it with Playwright

Preconditions: The [spec](../../../../tests/browser/workflows.spec.ts) loads `workflows-default` at `/workflows`.

```bash
pnpm exec playwright test tests/browser/workflows.spec.ts --project=tablet-7-landscape --grep 'selects a row without loading it' --trace on --retries=0
```

- **Preview**. Check that the detail pane shows Turbo while the strip and `app.readWorkflow()` still show House.
- **Load**. After **Use**, expect Turbo with three steps, Morning, Red Brick, Niche Zero at 5.2, 18 g in and 36 g out.

## Gotchas

A selected row alone says nothing about the loaded recipe. Check the strip and the Workflow.
