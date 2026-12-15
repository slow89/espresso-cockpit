import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { getReplaceDraftQuestion, getWaitingDraft } from "@/lib/profile-draft";
import type { ProfileRecord } from "@/rest/types";
import { useProfileDraftStore } from "@/stores/profile-draft-store";

import { actionButtonClassName } from "./action-button";
import { DiscardConfirmDialog } from "./discard-confirm-dialog";

interface LibraryEditActionProps {
  label?: string;
  record: ProfileRecord;
}

/**
 * Opens the record in the full-screen editor. It reads Resume while the record has the waiting
 * draft, and asks first when opening it would discard another profile's unsaved changes.
 */
export function LibraryEditAction({ record, label }: LibraryEditActionProps) {
  const navigate = useNavigate();
  const current = useProfileDraftStore((state) => state.current);
  const editRecord = useProfileDraftStore((state) => state.editRecord);
  // Temporary interaction state: the question being asked, kept so a change behind the dialog
  // can't reword or dismiss it while the operator is reading it.
  const [question, setQuestion] = useState<string | null>(null);

  function openInEditor() {
    editRecord(record);
    void navigate({ to: "/workflows/edit" });
  }

  function handleEdit() {
    const replaceQuestion = getReplaceDraftQuestion(current, record);

    if (replaceQuestion) {
      setQuestion(replaceQuestion);
    } else {
      openInEditor();
    }
  }

  return (
    <>
      <Button
        className={actionButtonClassName}
        onClick={handleEdit}
        size="sm"
        type="button"
        variant="outline"
      >
        {label ?? (getWaitingDraft(current)?.source.recordId === record.id ? "Resume" : "Edit")}
      </Button>

      {question ? (
        <DiscardConfirmDialog
          confirmLabel="Discard and open"
          message={question}
          onCancel={() => setQuestion(null)}
          onConfirm={() => {
            setQuestion(null);
            openInEditor();
          }}
        />
      ) : null}
    </>
  );
}
