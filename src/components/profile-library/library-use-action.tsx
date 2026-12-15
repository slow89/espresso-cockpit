import { Button } from "@/components/ui/button";
import type { ProfileRecord } from "@/rest/types";

import { useProfileWorkflow } from "./use-profile-workflow";
import { actionButtonClassName } from "./action-button";
import { DiscardConfirmDialog } from "./discard-confirm-dialog";
import type { ProfileLibraryView } from "./use-profile-library";

interface LibraryUseActionProps extends Pick<ProfileLibraryView, "link" | "loaded"> {
  record: ProfileRecord;
}

export function LibraryUseAction({ link, loaded, record }: LibraryUseActionProps) {
  const { action, mutation, request, expected, confirm, blockedReason } = useProfileWorkflow(
    { link, loaded },
    { record },
  );
  const isLoaded = action.kind === "loaded";

  function handleUse() {
    request(() => mutation.mutate({ expected, kind: "load", profile: record.profile }));
  }

  return (
    <>
      <Button
        className={actionButtonClassName}
        disabled={isLoaded || Boolean(blockedReason) || mutation.isPending}
        onClick={handleUse}
        size="sm"
        type="button"
      >
        {isLoaded ? "Loaded" : "Use"}
      </Button>

      {blockedReason ? (
        <p className="order-last min-w-0 font-mono text-[0.72rem] leading-4 text-highlight">
          {blockedReason}
        </p>
      ) : null}
      {mutation.error ? (
        <p className="order-last min-w-0 font-mono text-[0.72rem] leading-4 text-destructive">
          {mutation.error.message}
        </p>
      ) : null}

      {confirm ? <DiscardConfirmDialog {...confirm} confirmLabel="Discard and load" /> : null}
    </>
  );
}
