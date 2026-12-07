import { Button } from "@/components/ui/button";
import { useProfileDraftStore } from "@/stores/profile-draft-store";

/** Tells the operator, once, that an update made their stored draft unreadable. */
export function DroppedDraftNotice() {
  const isShown = useProfileDraftStore((state) => state.isDroppedDraftNoticePending);
  const dismiss = useProfileDraftStore((state) => state.dismissDroppedDraftNotice);

  if (!isShown) {
    return null;
  }

  return (
    <div
      className="flex shrink-0 items-center gap-3 border-b border-highlight/30 bg-highlight/10 py-1 pl-3 pr-2"
      role="status"
    >
      <p className="min-w-0 flex-1 font-mono text-[0.74rem] leading-4 text-highlight">
        A draft from an earlier version of Cockpit couldn't be restored.
      </p>
      <Button
        className="h-9 shrink-0 rounded-[3px] px-3 font-mono text-[0.72rem] uppercase tracking-[0.1em]"
        onClick={dismiss}
        size="sm"
        type="button"
        variant="outline"
      >
        Dismiss
      </Button>
    </div>
  );
}
