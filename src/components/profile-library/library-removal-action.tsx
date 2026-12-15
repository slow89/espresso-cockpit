import { Ellipsis, EyeOff, Trash2, Undo2 } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import type { ProfileLibrary } from "@/lib/profile-library";
import type { ProfileRecord } from "@/rest/types";

import { actionButtonClassName } from "./action-button";
import { useProfileRemoval } from "./use-profile-removal";

interface LibraryRemovalActionProps {
  library: ProfileLibrary;
  record: ProfileRecord;
  isLoaded: boolean;
  isRemoved: boolean;
}

export function LibraryRemovalAction({
  library,
  record,
  isLoaded,
  isRemoved,
}: LibraryRemovalActionProps) {
  const change = useProfileRemoval(library);
  const [open, setOpen] = useState(false);

  if (isRemoved) {
    return (
      <Button
        className={actionButtonClassName}
        disabled={change.isPending}
        onClick={() => change.mutate({ action: "restore", record })}
        size="sm"
        type="button"
      >
        <Undo2 aria-hidden className="size-4" /> Restore
      </Button>
    );
  }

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
