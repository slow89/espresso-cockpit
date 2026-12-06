import { useState } from "react";

import { Button } from "@/components/ui/button";
import { getUseAction, readMachine } from "@/lib/profile-library";
import { useMachineStateQuery, useUpdateWorkflowMutation } from "@/rest/queries";
import type { ProfileRecord } from "@/rest/types";
import { useDevicesStore } from "@/stores/devices-store";

import { actionButtonClassName } from "./action-button";
import { DiscardConfirmDialog } from "./discard-confirm-dialog";
import type { ProfileLibraryView } from "./use-profile-library";

interface LibraryUseActionProps extends Pick<ProfileLibraryView, "link" | "loaded"> {
  record: ProfileRecord;
}

export function LibraryUseAction({ link, loaded, record }: LibraryUseActionProps) {
  const { data: snapshot, isError: isMachineStateError } = useMachineStateQuery();
  const devices = useDevicesStore((state) => (state.connection === "live" ? state.devices : null));
  const updateWorkflowMutation = useUpdateWorkflowMutation();
  // Temporary interaction state: the question being asked, kept so a change behind the dialog
  // can't reword or dismiss it while the operator is reading it.
  const [confirmMessage, setConfirmMessage] = useState<string | null>(null);
  const action = getUseAction({
    link,
    loaded,
    machine: readMachine({
      devices,
      state: isMachineStateError ? undefined : snapshot?.state.state,
    }),
    record,
  });
  const blockedReason = action.kind === "blocked" ? action.reason : null;

  function load() {
    updateWorkflowMutation.mutate({ profile: record.profile });
  }

  function handleUse() {
    if (action.kind === "confirm") {
      setConfirmMessage(action.message);
    } else if (action.kind === "load") {
      load();
    }
  }

  return (
    <>
      <Button
        className={actionButtonClassName}
        disabled={
          action.kind === "loaded" || Boolean(blockedReason) || updateWorkflowMutation.isPending
        }
        onClick={handleUse}
        size="sm"
        type="button"
      >
        {action.kind === "loaded" ? "Loaded" : "Use"}
      </Button>

      {blockedReason ? (
        <p className="order-last min-w-0 font-mono text-[0.72rem] leading-4 text-highlight">
          {blockedReason}
        </p>
      ) : null}
      {updateWorkflowMutation.error ? (
        <p className="order-last min-w-0 font-mono text-[0.72rem] leading-4 text-destructive">
          {updateWorkflowMutation.error.message}
        </p>
      ) : null}

      {confirmMessage ? (
        <DiscardConfirmDialog
          blockedReason={blockedReason}
          confirmLabel="Discard and load"
          message={confirmMessage}
          onCancel={() => setConfirmMessage(null)}
          onConfirm={() => {
            setConfirmMessage(null);
            load();
          }}
        />
      ) : null}
    </>
  );
}
