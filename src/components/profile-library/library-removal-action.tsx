import { Ellipsis, EyeOff, Trash2, Undo2 } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import type { ProfileLibrary } from "@/lib/profile-library";
import { restoreBlocker } from "@/lib/profile-titles";
import { getProfileTitle } from "@/lib/workflow-utils";
import type { ProfileRecord } from "@/rest/types";
import { useProfileLibraryUiStore } from "@/stores/profile-library-ui-store";

import { actionButtonClassName } from "./action-button";
import { useProfileRemoval } from "./use-profile-removal";

interface RemoveMenuProps {
  library: ProfileLibrary;
  record: ProfileRecord;
  isLoaded: boolean;
}

interface LibraryRemovalActionProps extends RemoveMenuProps {
  isRemoved: boolean;
}

export function LibraryRemovalAction({
  library,
  record,
  isLoaded,
  isRemoved,
}: LibraryRemovalActionProps) {
  return isRemoved ? (
    <RestoreAction library={library} record={record} />
  ) : (
    <RemoveMenu isLoaded={isLoaded} library={library} record={record} />
  );
}

interface RestoreActionProps extends Pick<LibraryRemovalActionProps, "library" | "record"> {
  onDone?: () => void;
}

export function RestoreAction({ library, record, onDone }: RestoreActionProps) {
  const change = useProfileRemoval(library);
  const holder = restoreBlocker(library, record);
  return (
    <>
      <Button
        className={actionButtonClassName}
        disabled={change.isPending || Boolean(holder)}
        onClick={() => {
          change.mutate({ action: "restore", record });
          onDone?.();
        }}
        size="sm"
        type="button"
      >
        <Undo2 aria-hidden className="size-4" /> Restore
      </Button>
      {holder ? (
        <p className="min-w-0 break-words font-mono text-[0.72rem] leading-4 text-highlight">
          Another profile is titled{" "}
          <button
            className="h-9 min-w-9 max-w-full truncate align-middle font-semibold underline underline-offset-2"
            onClick={() => {
              const ui = useProfileLibraryUiStore.getState();
              ui.setChip("all");
              ui.selectRecord(holder.id);
              onDone?.();
            }}
            type="button"
          >
            {getProfileTitle(holder.profile)}
          </button>
          . Rename it first.
        </p>
      ) : null}
    </>
  );
}

function RemoveMenu({ library, record, isLoaded }: RemoveMenuProps) {
  const change = useProfileRemoval(library);
  const [open, setOpen] = useState(false);
  const Icon = record.isDefault ? EyeOff : Trash2;
  return (
    <div
      className="relative ml-auto"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") setOpen(false);
      }}
    >
      <Button
        aria-label="More profile actions"
        aria-expanded={open}
        className="size-10 rounded-[3px]"
        disabled={change.isPending}
        onClick={() => setOpen(!open)}
        size="icon"
        type="button"
        variant="outline"
      >
        <Ellipsis aria-hidden className="size-5" />
      </Button>
      {open ? (
        <Button
          className="absolute right-full top-0 z-10 mr-1 h-10 rounded-[4px] border-border bg-panel-strong px-4 text-destructive shadow-panel"
          onClick={() => {
            setOpen(false);
            change.mutate({ action: "remove", record, isLoaded });
          }}
          type="button"
          variant="outline"
        >
          <Icon aria-hidden className="size-4" />
          {record.isDefault ? "Hide" : "Delete"}
        </Button>
      ) : null}
    </div>
  );
}
