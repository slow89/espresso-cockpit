# 11 — Read a profile's History

**What to build:** The operator can see every version of a profile, what each save changed, and what going back would change, without leaving the Library. This ticket is read-only. Going back arrives in ticket 12. Tests use seeded Revisions, so this doesn't need Save to exist.

**Spec:** [spec](../../profile-editor/spec.md): History. Prototype for reference: branch `prototype/lineage-view`, Variant A, without its Open as draft button.

**Blocked by:** [01 — Browse the Profile Library and load with Use](01-browse-library-and-use.md)

**Issue:** [#41](https://github.com/slow89/espresso-cockpit/issues/41). Add the `in-progress` label to it when you start, and put `Closes #41` in the pull request.

**Status:** done

- [x] **History** in the detail pane swaps the list column for the profile's versions, with the top row "← Profiles · History of *House*" and the chips hidden. ← Profiles returns with the current version selected. An open History survives leaving the tab.
- [x] History is built from the library by following `parentId`, without calling `/lineage`. A visited set ends the walk on a cycle, and a missing parent ends it too.
- [x] It lists the records joined by Revision edges, branches included, newest first by `createdAt`. Title and notes edits never appear as versions.
- [x] Each row is at least 52px tall, with the date and time, badges (**Current**, **Bundled**, **Retired**, **Removed**), and one line of what that save changed. The first version reads "First version", and a **Bundled** original reads "Bundled original".
- [x] Copies sit under their version as "↳ Copied to *House decaf* ›", which selects that Fork in the Library.
- [x] The origin closes the list: "Created 2 Sep", "Copied from *House*, version of 12 Oct", or "Bundled with the Bridge as *Londonium*". The second opens that profile's History at that version.
- [x] **Bridge** links between **Bundled** records aren't shown.
- [x] The detail pane shows the version's stored title, its badges, the meta line ("Saved 12 Oct, 07:40 · 3 Steps"), `workflow-frame-chart`, and a change list of about 250px beside it, switching between **What this save changed** and **Going back changes** (disabled on the current version).
- [x] The change summary has one field per line, compares only what the machine runs, matches **Steps** by name and then position, and collapses a temperature shift on every **Step** to "Every Step +1 °C".
- [x] Core tests cover History building, branches, Forks, origins, the cycle and missing-parent guards, and the change summary. Browser tests cover a seeded profile with Revisions and Forks, and a **Retired** version.
- [x] At 1024×600 there is no critical overflow, and a screenshot baseline covers History.
- [x] `pnpm check` passes.

## Calls made while building

For later tickets, and worth a look where they go beyond the spec.

- **Change summary wording** goes past the spec's examples. Profile fields carry units and Off ("Tank preheat Off → 40 °C"), the boundary reads "Preinfusion Steps 1 → 2", a rename reads "Step 2 · name Fill → Soak", a reorder reads "Moved Decline to Step 2", a pump change is one line ("pump pressure 9 bar → flow 2 mL/s"), and a limiter reads "limiter Off → max flow 3 mL/s". It lives in `summarizeChanges` in `src/lib/profile-changes.ts`, ready for ticket 15's fewest-changes count.
- **Going back changes** is `describeGoingBack` in `src/lib/profile-history.ts`. On a **Bundled** original it already adds the title and notes lines from the spec's Further Notes call 4. Ticket 12 can reuse it as is.
- **A Fork with no visible record** shows as "↳ Copied to *X* (removed)" in plain text, since there's no Library row to select.
- **A Revision that runs the same as its parent** reads "No change to what the machine runs". Cockpit can't make one, because the Bridge hashes what the machine runs into the id.
- **A record that names itself as its parent** isn't a Fork. That guard sits in `findForkSource`, so the Library's "Copy of" gets it too.
- **Dates** use local time, no year, and a fixed month table, because ICU versions disagree on "Sep" and "Sept".
- **The change panel is 236px**, not 250, so the chart's readout values fit at 1024px.
- **The action bar** moved from `LibraryUseAction` into `LibraryDetail` so it can hold History. Ticket 02's Edit button lands in the same bar.
- **Fake Bridge:** `house-v1` and `bundled-blooming` now differ from their Revisions in what the machine runs. The new `workflows-history` scenario adds a branch and a Revision of a **Retired Bundled** version.
- **`pnpm check` with port 4173 taken:** the main checkout's dev server held 4173, so the smoke step ran with the app on port 4274 and the fake Bridge on its usual 18080. Every step passed.
