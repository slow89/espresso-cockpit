import { toast } from "sonner";

export function showVisualizerToast(message: string) {
  toast(message, {
    classNames: {
      description: "hidden",
      toast:
        "min-h-0 rounded-[12px] border border-[color:var(--status-info-border)] bg-[color:var(--status-info-surface)] px-3 py-2 text-[color:var(--status-info-foreground)] shadow-panel",
      title: "font-mono text-[0.8rem] font-medium leading-4 tracking-[0.01em]",
    },
    duration: 2400,
  });
}

export const PROFILE_EDITOR_TOASTER_ID = "profile-editor";

/** One id, so a later delete replaces the toast: only the latest delete can be undone. */
const STEP_DELETED_TOAST_ID = "step-deleted";

const actionToastClassNames = {
  actionButton:
    "ml-auto h-10 shrink-0 rounded-[3px] border border-[color:var(--status-info-border)] px-4 font-mono text-[0.74rem] font-semibold uppercase tracking-[0.1em] active:bg-[color:var(--status-info-border)]",
  title: "text-[0.8rem] font-medium leading-4",
  toast:
    "flex w-[min(20rem,calc(100vw-1rem))] items-center gap-3 rounded-[12px] border border-[color:var(--status-info-border)] bg-[color:var(--status-info-surface)] py-1.5 pl-3 pr-1.5 text-[color:var(--status-info-foreground)] shadow-panel",
};

/**
 * "Deleted Fill · Undo". `undo` returns whether the Step came back. When it didn't, the toast stays
 * and says why instead of closing.
 */
export function showStepDeletedToast(label: string, undo: () => boolean) {
  toast(`Deleted ${label}`, {
    action: {
      label: "Undo",
      onClick: (event) => {
        if (undo()) {
          return;
        }

        event.preventDefault();
        toast(`Can't undo: the Steps changed since ${label} was deleted`, {
          action: undefined,
          classNames: actionToastClassNames,
          id: STEP_DELETED_TOAST_ID,
          toasterId: PROFILE_EDITOR_TOASTER_ID,
        });
      },
    },
    classNames: actionToastClassNames,
    duration: 6000,
    id: STEP_DELETED_TOAST_ID,
    toasterId: PROFILE_EDITOR_TOASTER_ID,
  });
}

export function showProfileToast(message: string, undo?: () => void) {
  toast(message, {
    action: undo ? { label: "Undo", onClick: undo } : undefined,
    classNames: actionToastClassNames,
    duration: 8000,
    id: "profile-visibility",
    // Keep Undo above the Library actions and the editor ruler.
    style: { bottom: "3rem", backgroundColor: "var(--status-info-surface)", borderStyle: "solid" },
  });
}
