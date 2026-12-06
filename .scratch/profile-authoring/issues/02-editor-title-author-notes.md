# 02 — Open a profile in the editor and save its title, author, and notes

**What to build:** The operator taps **Edit** on a visible profile and gets a full-screen editor over the nav, then changes the title, author, or notes and saves them in place. The work is a **Profile Draft** stored on the tablet, so a reload doesn't lose it. This is the thinnest path through the editor route, the draft store, and a library write. **Step** editing arrives in the next tickets.

**Spec:** [spec](../../profile-editor/spec.md): Save (the in-place row), Titles, Profile Draft, Editor layout (header, message strip, text sheet), Bridge contract.

**Blocked by:** [01 — Browse the Profile Library and load with Use](01-browse-library-and-use.md)

**Issue:** [#32](https://github.com/slow89/espresso-cockpit/issues/32). Add the `in-progress` label to it when you start, and put `Closes #32` in the pull request.

**Status:** done

- [x] **Edit** in the detail pane opens a full-screen route over the nav, with a header holding **← Library**, **Brew**, the title ✎ with its badges, and **Save**.
- [x] **← Library** returns with the same selection, Android back acts the same, and **Brew** goes to Brew. Nothing navigates on its own.
- [x] The editor route names no profile. It shows the current draft, a reload lands back on it, and with no draft it falls back to the Library.
- [x] The draft is held in one persisted store on the tablet, never on the **Bridge**. It holds the complete profile as the **Bridge** returned it, and it's versioned from the start.
- [x] A single text sheet, anchored to the top of the screen, edits the title (from the header) and the author and notes (from a Profile settings row in the left column). The title can't be left empty.
- [x] A draft has unsaved changes only while it differs from its base. An edit that is undone counts as no change, and a clean draft shows "Save: nothing has changed" in the strip.
- [x] Saving a change to only the title, author, or notes sends a `PUT` with the complete profile and no `metadata` key. The id, `parentId`, `createdAt`, visibility, and `metadata` are kept. The editor stays open, and the base moves to what was written.
- [x] On a **Bundled Profile**, these fields are locked with the reason shown.
- [x] Titles are trimmed when saved, and compared trimmed and ignoring case. Save is blocked with an inline message only when it would create a new clash: keeping the title the profile already has is always allowed. Removed and Superseded records don't count.
- [x] Disabled actions show their reason in the message strip.
- [x] **Bridge** errors show the body's `message`, falling back to `error`.
- [x] The fake **Bridge** models the in-place `PUT`, and answers 400 to a `profile` edit on a **Bundled** record.
- [x] Core tests cover the draft comparison and the title rules. Browser tests cover an in-place Save, asserting what the fake holds afterwards, and a reload mid-edit.
- [x] `pnpm check` passes.

## Calls made while building

For later tickets, and worth a look where they go beyond the spec.

- **The editor's route is `/workflows/edit`.** Entering it selects the draft's source in the Library (in the route's `beforeLoad`), so **← Library** and Android back land on it even after a reload clears the Library's UI store. **← Library** goes back in history when it can, rather than pushing a new entry.
- **Save on the loaded profile doesn't write the Workflow yet.** That's ticket 08. Until then, renaming the loaded profile leaves the strip reading "Not saved".
- **Edit on the loaded profile seeds from the library record**, not the Workflow copy. Ticket 08 changes that.
- **Edit resumes a waiting draft of the same record**, and replaces a draft of another record without asking. Ticket 03 adds the confirm.
- **Typing a text field back restores the base's exact stored form**, including a missing key, so an undone edit leaves nothing to save. Titles are trimmed when set, and again when saved.
- **Title, author, and notes lock until the Profile Library has been read**, since until then nobody knows whether the source is Bundled. Save also refuses an in-place write on a Bundled source outright, as a backstop.
- **Save refuses a change to what the machine runs** with "Save: changes to how the profile runs can't be saved yet". Nothing can make one yet; ticket 04 replaces it with the Revision path.
- **Bridge errors prefer `message` everywhere** in the REST client, not only for profile writes.
- **The fake Bridge answers 500 "Not modelled"** to a `PUT` that changes what the machine runs, as a tripwire, since the real one would move the record to a new id. It also gained `/__control/fail-next`, which ticket 04 asked for.
- **The Playwright fixture clears storage on a tab's first load only**, so a reload keeps the persisted draft.
