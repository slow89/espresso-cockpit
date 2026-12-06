import { useState } from "react";

import { useProfileLibrary } from "@/components/profile-library/use-profile-library";
import {
  getSaveDecision,
  getTextFieldLock,
  hasUnsavedChanges,
  type ProfileDraft,
  type ProfileTextField,
} from "@/lib/profile-draft";
import { isLinkedRecord } from "@/lib/profile-library";
import { useUpdateProfileMutation } from "@/rest/queries";
import { useProfileDraftStore } from "@/stores/profile-draft-store";

import { EditorHeader } from "./editor-header";
import { EditorMessageStrip, type EditorMessage } from "./editor-message-strip";
import { ProfileSettingsPanel } from "./profile-settings-panel";
import { TextSheet } from "./text-sheet";

interface ProfileEditorProps {
  current: ProfileDraft;
}

/** The full-screen editor over the nav. It shows the one Profile Draft and never names a profile. */
export function ProfileEditor({ current }: ProfileEditorProps) {
  const view = useProfileLibrary();
  const completeSave = useProfileDraftStore((state) => state.completeSave);
  const discardChanges = useProfileDraftStore((state) => state.discardChanges);
  const setTextField = useProfileDraftStore((state) => state.setTextField);
  const updateProfileMutation = useUpdateProfileMutation();
  // Temporary interaction state: which field the text sheet is open on.
  const [sheetField, setSheetField] = useState<ProfileTextField | null>(null);
  const library = view.isRead ? view.library : null;
  const source = library?.recordById(current.source.recordId);
  const isLoaded = Boolean(source && isLinkedRecord(view.link, source));
  const lockReason = getTextFieldLock(library, current);
  const save = getSaveDecision(library, current);
  const messages: EditorMessage[] = [
    view.error ? { text: view.error.message, tone: "error" } : null,
    updateProfileMutation.error
      ? { text: updateProfileMutation.error.message, tone: "error" }
      : null,
    lockReason ? { text: lockReason, tone: "muted" } : null,
    updateProfileMutation.isPending ? { text: "Save: saving…", tone: "muted" } : null,
    save.kind === "blocked" ? { text: save.reason, tone: "muted" } : null,
  ].filter((message): message is EditorMessage => message != null);

  async function handleSave() {
    if (save.kind !== "update-in-place") {
      return;
    }

    // Awaited rather than given to `mutate` callbacks, which don't run if the operator leaves the
    // editor before the Bridge answers. The failure is shown from the mutation's `error`.
    const savedFrom = current.draft;
    const written = await updateProfileMutation
      .mutateAsync({ id: save.recordId, profile: save.profile })
      .catch(() => null);

    if (written) {
      completeSave(save.recordId, savedFrom, written.profile);
    }
  }

  function handleDiscard() {
    updateProfileMutation.reset();
    discardChanges();
  }

  function handleSheetDone(value: string) {
    if (sheetField) {
      setTextField(sheetField, value);
    }

    updateProfileMutation.reset();
    setSheetField(null);
  }

  return (
    <div
      className="fixed inset-x-0 top-0 z-40 flex h-[var(--app-viewport-height)] flex-col bg-shell"
      data-testid="profile-editor"
    >
      <EditorHeader
        badges={{
          isBundled: Boolean(source?.isDefault),
          differsFromSaved: isLoaded && view.link.status === "differs",
          isLoaded,
          isUnsaved: hasUnsavedChanges(current),
        }}
        draft={current.draft}
        isSaving={updateProfileMutation.isPending}
        isSaveDisabled={save.kind === "blocked" || updateProfileMutation.isPending}
        isTitleLocked={Boolean(lockReason)}
        onDiscard={handleDiscard}
        onEditTitle={() => setSheetField("title")}
        onSave={handleSave}
      />
      <EditorMessageStrip messages={messages} />
      <ProfileSettingsPanel
        draft={current.draft}
        isLocked={Boolean(lockReason)}
        onEdit={setSheetField}
      />

      {sheetField ? (
        <TextSheet
          current={current}
          field={sheetField}
          key={sheetField}
          library={library}
          onClose={() => setSheetField(null)}
          onDone={handleSheetDone}
        />
      ) : null}
    </div>
  );
}
