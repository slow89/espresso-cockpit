import { Button } from "@/components/ui/button";
import type { Reconciliation } from "@/lib/profile-reconciliation";
import { cn } from "@/lib/utils";
import { getProfileTitle } from "@/lib/workflow-utils";
import { useProfileDraftStore } from "@/stores/profile-draft-store";

export interface EditorMessage {
  action?: { label: string; onClick?: () => void };
  control?: React.ReactNode;
  text: string;
  tone: "error" | "muted" | "warning";
}

interface EditorMessageStripProps {
  conflict: Extract<Reconciliation, { kind: "conflict" }> | null;
  messages: EditorMessage[];
}

/** One line per message, under the header: what went wrong, then why actions are disabled. */
export function EditorMessageStrip({ conflict, messages }: EditorMessageStripProps) {
  const openDraft = useProfileDraftStore((state) => state.openDraft);
  if (!conflict && messages.length === 0) {
    return null;
  }

  return (
    <div
      className="shrink-0 border-b border-border/30 bg-panel-strong/15 py-0.5"
      data-testid="editor-message-strip"
    >
      {conflict ? (
        <div className="flex items-center gap-2 bg-highlight/10 px-3 py-0.5">
          <p
            className="flex min-w-0 flex-1 gap-1 font-mono text-[0.8rem] text-highlight"
            role="alert"
          >
            <strong className="truncate">{getProfileTitle(conflict.next.base)}</strong>{" "}
            <span className="shrink-0">changed since you started editing</span>
          </p>
          <Button
            className="shrink-0 rounded-[4px] text-xs tracking-normal"
            onClick={() => openDraft(conflict.startOver)}
            size="sm"
            type="button"
            variant="outline"
          >
            Start over from current
          </Button>
          <Button
            className="shrink-0 rounded-[4px] text-xs tracking-normal"
            onClick={() => openDraft(conflict.next)}
            size="sm"
            type="button"
          >
            Keep my edits
          </Button>
        </div>
      ) : null}
      {messages.map((message) => (
        <div className="flex items-center gap-2 px-3" key={message.text}>
          <p
            className={cn(
              "min-w-0 truncate py-[3px] font-mono text-[0.72rem] leading-4",
              message.tone === "error" && "text-destructive",
              message.tone === "warning" && "text-highlight",
              message.tone === "muted" && "text-muted-foreground",
            )}
            role={message.tone === "muted" ? undefined : "alert"}
          >
            {message.text}
          </p>
          {message.control}
          {message.action ? (
            <button
              className="h-9 shrink-0 rounded-[3px] border border-border/60 px-3 font-mono text-[0.72rem] font-semibold uppercase tracking-[0.08em] text-foreground transition active:bg-panel disabled:opacity-50"
              disabled={!message.action.onClick}
              onClick={message.action.onClick}
              type="button"
            >
              {message.action.label}
            </button>
          ) : null}
        </div>
      ))}
    </div>
  );
}
