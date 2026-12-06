# 03 — Find, resume, and discard a waiting draft

**What to build:** A draft with unsaved changes can wait for as long as it needs to. The operator can always see that one is waiting, get back to it, or drop it, and can't lose it to another profile without being asked. Brew says when work is waiting.

**Spec:** [spec](../../profile-editor/spec.md): Profile Draft (Finding it, The guard, How it ends), Brew.

**Blocked by:** [02 — Open a profile in the editor and save its title, author, and notes](02-editor-title-author-notes.md)

**Issue:** [#33](https://github.com/slow89/espresso-cockpit/issues/33)

**Status:** done

- [x] A draft with unsaved changes shows a chip in the loaded-profile strip: "✎ *Title* · Resume", which opens the editor.
- [x] The draft's profile shows a **Draft** badge in its row and detail header, and its **Edit** reads **Resume**.
- [x] A clean draft stays stored, but nothing flags it as waiting and nothing guards it.
- [x] **Discard changes** appears in the editor header only while the draft has unsaved changes, and resets the draft to its base in one tap.
- [x] Opening a different profile replaces the draft. If the draft has unsaved changes, it first asks "*Title* has unsaved changes. Opening *Other* discards them." with **Discard and open** or **Cancel**. Opening the same profile resumes its draft.
- [x] The draft survives **← Library**, **Brew**, Android back, and a reload.
- [x] A stored draft the current build can't read is dropped, with a one-time notice: "A draft from an earlier version of Cockpit couldn't be restored."
- [x] Brew's top-bar profile button reads "✎ DRAFT" instead of "PROFILES" while any draft has unsaved changes. It keeps its width and target, and still opens the Library. It's derived from the draft store.
- [x] The Library's and editor's layouts stay within 1024×600 with these badges and the chip showing.
- [x] Browser tests cover the chip, Resume, Discard changes, the replace confirm with both choices, the Brew label, and a stored draft from an older store version.
- [x] `pnpm check` passes.

## Calls made while building

For later tickets, and worth a look where they go beyond the spec.

- **The chip shows for every waiting draft**, the loaded profile's included. Ticket 08 adds **Edit loaded**, and with it the rule that a draft of the loaded profile gets a **Draft** badge beside the title instead of a chip.
- **The chip, Brew's label, and the replace question use the draft's current title**, as edited, not the title it started from.
- **The ✎ is the Pencil icon** used for the editor's title ✎, not the text glyph. Brew's two labels share one grid cell, so swapping them can't change the button's width.
- **The dropped-draft notice is a row under the Profiles tab's strip, with Dismiss.** It's stored until dismissed, so a reload before the operator reads it doesn't lose it. A redeploy that reloads the editor falls back to the Library, so it's seen there first. It doesn't show on Brew.
- **Version 1 is the store's first, so a draft stored under any other version is dropped**, with no migrations to try. A draft under version 1 that doesn't parse is dropped the same way.
- **Discard changes is disabled while a Save is writing**, so the two can't race.
- **The Use and replace confirms share one dialog**, `discard-confirm-dialog.tsx`, which tickets 07 and 08 can reuse for + New, Duplicate, and Edit loaded.
