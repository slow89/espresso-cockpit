import { useNavigate } from "@tanstack/react-router";

import { Button } from "@/components/ui/button";
import type { ProfileRecord } from "@/rest/types";
import { useProfileDraftStore } from "@/stores/profile-draft-store";

import { actionButtonClassName } from "./library-use-action";

interface LibraryEditActionProps {
  record: ProfileRecord;
}

/** Opens the record in the full-screen editor, resuming its draft if one is waiting. */
export function LibraryEditAction({ record }: LibraryEditActionProps) {
  const navigate = useNavigate();
  const editRecord = useProfileDraftStore((state) => state.editRecord);

  function handleEdit() {
    editRecord(record);
    void navigate({ to: "/workflows/edit" });
  }

  return (
    <Button
      className={actionButtonClassName}
      onClick={handleEdit}
      size="sm"
      type="button"
      variant="outline"
    >
      Edit
    </Button>
  );
}
