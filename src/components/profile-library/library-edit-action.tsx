import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import { getReplaceDraftQuestion, type ProfileDraft } from "@/lib/profile-draft";
import { useProfileDraftStore } from "@/stores/profile-draft-store";

import { actionButtonClassName } from "./action-button";
import { DiscardConfirmDialog } from "./discard-confirm-dialog";
import { LibraryWriteButton } from "./library-write-button";

interface LibraryEditActionProps {
  label: string;
  disabled?: boolean;
  openTitle?: boolean;
  createDraft: (current: ProfileDraft | null) => ProfileDraft;
}

export function LibraryEditAction({
  label,
  disabled,
  createDraft,
  openTitle,
}: LibraryEditActionProps) {
  const navigate = useNavigate();
  const openDraft = useProfileDraftStore((state) => state.openDraft);
  const [pending, setPending] = useState<{ question: string; next: ProfileDraft } | null>(null);

  function openInEditor(next: ProfileDraft) {
    setPending(null);
    openDraft(next, openTitle ? { kind: "profile", field: "title" } : null);
    void navigate({ to: "/workflows/edit" });
  }

  function handleEdit() {
    const { current } = useProfileDraftStore.getState();
    const next = createDraft(current);
    const question = getReplaceDraftQuestion(current, next);

    if (question) {
      setPending({ next, question });
    } else {
      openInEditor(next);
    }
  }

  return (
    <>
      <LibraryWriteButton
        className={actionButtonClassName}
        disabled={disabled}
        onClick={handleEdit}
        size="sm"
        type="button"
        variant="outline"
      >
        {label}
      </LibraryWriteButton>

      {pending ? (
        <DiscardConfirmDialog
          confirmLabel="Discard and open"
          message={pending.question}
          onCancel={() => setPending(null)}
          onConfirm={() => openInEditor(pending.next)}
        />
      ) : null}
    </>
  );
}
