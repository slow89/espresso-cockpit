# 04 — Change a Step with the ruler and Save a Profile Revision

**What to build:** This is the core of the feature. The operator picks a **Step**, drags the ruler to change its target or temperature, watches the **Step** chart move, and taps Save. Save makes a **Profile Revision** and hides the source, so the Library still shows one entry and the earlier version stays as a **Superseded Profile**. **Bundled Profiles** work the same way. The other fields and the list's actions arrive in the next tickets.

**Spec:** [spec](../../profile-editor/spec.md): Save, Ruler, Fields and limits (limits, precision and display), Editor layout (Step list, Panel), Bridge contract. Why Save doesn't overwrite: [ADR 0003](../../../docs/adr/0003-save-makes-a-profile-revision.md). Prototypes for reference: branches `prototype/numeric-input`, Variant C, and `prototype/step-editor-layout`, Variant A.

**Blocked by:** [02 — Open a profile in the editor and save its title, author, and notes](02-editor-title-author-notes.md)

**Issue:** [#34](https://github.com/slow89/espresso-cockpit/issues/34)

**Status:** done

- [x] The left column (236px) lists Profile settings first, then one 40px row per **Step**: number, name or "Step N", and the goal in short. One **Step** is always selected, marked with an amber bar and tint. The list scrolls past about 7 rows.
- [x] The panel shows "Step 1 of 4 · *Fill* ✎", which opens the name's text sheet, plus tiles for the target and temperature. A blank **Step** name displays as "Step N", and nothing is written into the name.
- [x] A new **Step** chart, about 108px tall, has one equal-width column per **Step**, at least 44px wide, as the spec describes. It updates as the draft changes. Tapping a column selects that **Step** and scrolls its row into view. A 20-**Step** profile fits.
- [x] Tapping a value tile binds the ruler to it, marked by an amber border.
- [x] The ruler sits along the bottom of the editor (about 116px). Dragging moves one fine step per 14px tick with snapping, and press-and-hold ± ends move by the coarse step with acceleration. Labels, tick tiers, dimmed out-of-range ticks, and clamping follow the spec. The keyboard never opens for a number.
- [x] A ruler edit stores the value at its grid step with no float noise, so 9.1 is saved as 9.1. Untouched values are saved exactly as stored. Stored values show their real decimals up to 3, and the DE1 "machine" hint shows when the machine would run something different.
- [x] Save on a change to what the machine runs sends a `POST` with `parentId` and the namespaced revision marker, then sets the source `hidden`. The title carries over unless it was renamed. New records' `metadata` holds only the marker.
- [x] A **Bundled Profile** is saved the same way, and the Revision takes its place without the **Bundled** badge. Its title, author, and notes unlock once something the machine runs has changed.
- [x] "Changed" means the draft differs from its source. An undone edit makes no Revision.
- [x] A dedup is read from the `POST`'s response, never checked beforehand. Cockpit then skips the hide and keeps the draft open and unsaved, and the message names the match: "Identical to *X*" with an action to open it, "Same as the version from *time*", or "Identical to *X* (deleted)". Tickets 12 and 10 add the last two's actions.
- [x] If the hide fails, Cockpit retries once, then says both versions are now visible. Nothing repairs this automatically.
- [x] After a Save, the editor stays open, the base and source move to the new record, and the Library selection follows it.
- [x] The selected **Step** is stored with the draft, using stable per-**Step** keys, so Resume lands where the operator left off.
- [x] The fake **Bridge** hashes ids over what the machine runs, Step names included, dedups `POST` even onto hidden, deleted, or **Bundled** records, ignores the new title and `parentId` on a dedup, and gains a control that fails the next matching request.
- [x] Core tests cover what a Save would do, dedup reading, grid rounding, display decimals, and machine hints. Browser tests cover a Revision and a **Bundled** Revision against what the fake holds, each collision message, a failed hide, and the ruler changing and clamping a value.
- [x] At 1024×600 there is no critical overflow with 20 **Steps**, and tap targets are at least 36px.
- [x] One Save round trip is tagged `@smoke`, so that `pnpm check` runs it, and a screenshot baseline covers the editor.
- [x] `pnpm check` passes.

## Calls made while building

For later tickets, and worth a look where they go beyond the spec.

- **A 20-Step chart scrolls sideways.** Twenty 44px columns don't fit the ~770px panel, so the chart scrolls inside itself and the page never overflows. Tapping a list row scrolls its column into view, as tapping a column does its row.
- **"Predates the save" is read from the library, not clocks.** A returned record that was already in the library the Save started from counts as a dedup, as does one that's Bundled, not visible, or carries another title or `parentId`. `createdAt` isn't compared, since the tablet's and the Bridge's clocks can differ.
- **Open on "Identical to *X*" selects *X* in the Library**, rather than opening it in the editor, so the draft survives.
- **While Profile settings shows, its row takes the amber bar** and no Step row does. The chart still marks the selected Step, and the ruler unbinds, since those settings have no numbers until ticket 05.
- **The ruler starts on the target and keeps the same field across Steps.** The bound field and the panel aren't stored with the draft, so Resume lands on the right Step with the target bound.
- **An off-grid value snaps toward the drag.** 92.3 °C goes to 92.5 one tick up and 92.0 one tick down. The ± ends move by the coarse step from there.
- **Step names are trimmed when set in the sheet, not when saved**, so a stored name nobody touched is sent back exactly. Trimming on save would change the id of an in-place `PUT`.
- **Base and draft Steps line up by index** (`findBaseStep` in `profile-draft.ts`). Ticket 06 has to change that once Steps reorder.
- **A Save's messages clear on the next edit**, except "both versions are now visible", which stays until the next Save, since it's about the library.
- **The draft store is now version 2.** A version 1 draft gains Step keys instead of being dropped.
- **The ruler's rail is a focusable slider**, and the arrow keys move it one fine step. Hold-to-repeat waits 400 ms, then repeats from 180 ms down to 45 ms.
- **Save on the loaded profile still doesn't write the Workflow.** That's ticket 08.
- **The fake Bridge's hash drops nulls**, standing in for the real Bridge normalising `exit: null` and a missing `exit` to the same thing.

