import { Button } from "@/components/ui/button";
import { ModalDialog } from "@/components/ui/modal-dialog";

import { actionButtonClassName } from "./action-button";

interface DiscardConfirmDialogProps {
  /** Why the confirming action can't go ahead right now, shown under the question. */
  blockedReason?: string | null;
  confirmLabel: string;
  message: string;
  onCancel: () => void;
  onConfirm: () => void;
}

/** Asks before an action throws away unsaved work, naming what would be lost. */
export function DiscardConfirmDialog({
  blockedReason,
  confirmLabel,
  message,
  onCancel,
  onConfirm,
}: DiscardConfirmDialogProps) {
  return (
    <ModalDialog label="Discard unsaved changes" onClose={onCancel}>
      <p className="font-mono text-[0.84rem] leading-5 text-foreground">{message}</p>
      {blockedReason ? (
        <p className="mt-2 font-mono text-[0.72rem] leading-4 text-highlight">{blockedReason}</p>
      ) : null}
      <div className="mt-4 flex justify-end gap-2">
        <Button
          className={actionButtonClassName}
          onClick={onCancel}
          size="sm"
          type="button"
          variant="outline"
        >
          Cancel
        </Button>
        <Button
          className={actionButtonClassName}
          disabled={Boolean(blockedReason)}
          onClick={onConfirm}
          size="sm"
          type="button"
        >
          {confirmLabel}
        </Button>
      </div>
    </ModalDialog>
  );
}
