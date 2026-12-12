# 05 — Every Step field and flagged stored values

**What to build:** The operator can edit everything a **Step** and a **Profile** carry, all visible with nothing behind a disclosure, and a value the machine would wrap is called out rather than quietly run. Opening a profile can't change it: stored values load untouched, and undoing an edit leaves no trace.

**Spec:** [spec](../../profile-editor/spec.md): Fields and limits (all of it), Editor layout (Panel, Profile settings).

**Blocked by:** [04 — Change a Step with the ruler and Save a Profile Revision](04-ruler-step-edit-and-revision.md)

**Issue:** [#35](https://github.com/slow89/espresso-cockpit/issues/35)

**Status:** done

- [x] The panel shows four groups in four columns: **Temperature**, **Goal**, **Stop after**, and **Move on if**, with the toggles, tiles, and Off states the spec lists. Cap, Range, and the exit's value appear only when on.
- [x] Every tile clamps to the spec's limits and uses its fine and coarse steps. Max time reads Instant at 0; Max volume and Weight read Off at 0.
- [x] Switching pump mode keeps one pair per mode (target with its cap) and restores it exactly on switching back. A mode not yet used starts at 9.0 bar or 2.0 mL/s with the cap Off. A cap never carries over to the other axis.
- [x] **Off** on an exit omits `exit` and never writes 0. **Move on if** can't make an exit of value 0 from the ruler.
- [x] A limiter turned off saves as `null`, except that one that was off when loaded returns to its exact stored form, so undoing leaves no change.
- [x] Turning an exit or limiter off and on, or switching exit type, brings back the last value while the draft is open. These remembered values persist with the draft.
- [x] Stored values load exactly as stored, and a value changes only when the ruler moves on it, snapping into range.
- [x] A **blocking** value (per the spec's table, using the research's thresholds) shows what would run ("Runs as 0 bar"), gives its **Step** row a red dot, and disables Save with the reason.
- [x] A **warning** value shows a note, gives its row an amber dot, and allows saving. This includes an exit value of 0 and a preinfusion boundary past the last **Step**.
- [x] Profile settings show beverage type as a five-way choice, Tank preheat and Stop at volume tiles (the latter labelled "Used only without a scale"), and Author and Notes rows. `target_weight` and `version` are hidden and saved unchanged.
- [x] When the **Bridge** reports `gatewayMode: "full"`, one line under the weight exit reads "The Bridge doesn't run weight exits in Full gateway mode."
- [x] Every write sends the complete profile, with nothing re-derived. The **Step** schema accepts explicit nulls for `exit`, `weight`, and `limiter`, and `targetWaterVolume` is no longer dropped from the **Workflow** context.
- [x] Core tests cover every limit, the wrap and warning boundaries, pump-mode pairs, and the limiter's stored forms. Browser tests cover a scenario with stored values that wrap and warn, and the `full` gateway mode.
- [x] At 1024×600, all four groups fit with every field on, and the panel scrolls only as the spec allows.
- [x] `pnpm check` passes.

## Calls made while building

For later tickets, and worth a look where they go beyond the spec.

- **Blocking means the Bridge's own encoder would wrap the value.** The encoders copy reaprime's expressions (`trunc(0.5 + v × 16)` into one byte, and so on), so the thresholds land exactly on the research's 15.97 and −0.094. "Runs as" shows what that byte decodes to. Beyond the spec's table, a volume of −1 or less also blocks, since it wraps to 1023 mL.
- **A new exit or cap starts at 0.1, and a new range at 0.6.** Turning one on binds the ruler to its tile, so the next drag sets it.
- **Exit memory is per type.** Pressure and flow each keep their last condition and value. Switching type brings back the other type's, or starts at 0.1, keeping the current Over or Under.
- **Off on an exit omits the key, unless the exit was off when loaded.** Then it comes back in its stored form, usually the Bridge's `exit: null`, as a limiter does, so an undone edit sends nothing new.
- **Weight Off saves as `null`**, as the Bridge writes it, unless the weight was already off when loaded, which keeps its stored form.
- **Any value moved back to the base's restores its stored form**, absent keys included, for Step values, sensor, transition, beverage type, tank preheat, and stop at volume.
- **A value outside the range snaps to the nearest limit on the first tick**, then moves from there. 16 bar goes to 12.0 one tick down and 11.9 on the next.
- **A blocking value disables Save before "nothing has changed"**, so a wrapping profile names its problem as soon as it opens.
- **Profile-level flags** (more than 20 Steps, preinfusion past the last Step) show as notes at the top of Profile settings, and its row gets the dot. Ticket 06's divider is the better home for the boundary note.
- **Below 1024px wide the four groups sit two by two**, so the toggles stay readable in portrait.
- **Value tiles are tighter** (14px label and note lines), so every field on, with notes and one message line, fits 1024×600 unscrolled. Two message lines scroll the panel about half a tile.
- **Remembered values are stored with the draft** under `stepMemory`. Drafts stored before this read as remembering nothing, so the store stays at version 2. Discard forgets them.
- **The Workflow's `targetWaterVolume` is now parsed**, but nothing shows when it overrides Stop at volume yet.

