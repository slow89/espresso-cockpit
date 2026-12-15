import { Ellipsis, EyeOff, Trash2, Undo2 } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { versionBlocker } from "@/lib/profile-history";
import type { ProfileLibrary } from "@/lib/profile-library";
import { restoreBlocker } from "@/lib/profile-titles";
import { getProfileTitle } from "@/lib/workflow-utils";
import type { ProfileRecord } from "@/rest/types";
import { useProfileLibraryUiStore } from "@/stores/profile-library-ui-store";

import { actionButtonClassName } from "./action-button";
import { LibraryWriteButton } from "./library-write-button";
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
  removed?: ProfileRecord;
}

export function RestoreAction({ library, record, removed, onDone }: RestoreActionProps) {
  const change = useProfileRemoval(library);
  const blocker = removed ? versionBlocker(library, removed, record) : null;
  const retired = blocker?.kind === "retired" ? blocker : null;
  const replacement = retired?.link;
  const holder = retired ? null : restoreBlocker(library, record);

  function openProfile(id: string) {
    const ui = useProfileLibraryUiStore.getState();
    ui.setChip("all");
    ui.selectRecord(id);
    onDone?.();
  }

  return (
    <>
      <LibraryWriteButton
        className={actionButtonClassName}
        disabled={
          change.isPending || Boolean(holder || retired) || library.classOf(record.id) === "visible"
        }
        onClick={() => {
          change.mutate({ action: "restore", record, removed });
          onDone?.();
        }}
        size="sm"
        type="button"
      >
        <Undo2 aria-hidden className="size-4" /> {removed ? "Restore this version" : "Restore"}
      </LibraryWriteButton>
      {retired ? (
        <>
          <p className="font-mono text-[0.72rem] leading-4 text-highlight">{retired.reason}</p>
          {replacement ? (
            <button
              type="button"
              className="min-h-10 text-left font-mono text-[0.74rem] text-highlight underline"
              onClick={() => openProfile(replacement.id)}
            >
              {retired.label}
            </button>
          ) : null}
        </>
      ) : null}
      {holder ? (
        <p className="min-w-0 break-words font-mono text-[0.72rem] leading-4 text-highlight">
          Another profile is titled{" "}
          <button
            className="h-9 min-w-9 max-w-full truncate align-middle font-semibold underline underline-offset-2"
            onClick={() => openProfile(holder.id)}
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
        <LibraryWriteButton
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
        </LibraryWriteButton>
      ) : null}
    </div>
  );
}
