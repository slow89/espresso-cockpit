import { cn } from "@/lib/utils";

export interface EditorMessage {
  text: string;
  tone: "error" | "muted";
}

interface EditorMessageStripProps {
  messages: EditorMessage[];
}

/** One line per message, under the header: what went wrong, then why actions are disabled. */
export function EditorMessageStrip({ messages }: EditorMessageStripProps) {
  if (messages.length === 0) {
    return null;
  }

  return (
    <div
      className="shrink-0 border-b border-border/30 bg-panel-strong/15 py-0.5"
      data-testid="editor-message-strip"
    >
      {messages.map((message) => (
        <p
          className={cn(
            "truncate px-3 py-[3px] font-mono text-[0.72rem] leading-4",
            message.tone === "error" ? "text-destructive" : "text-muted-foreground",
          )}
          key={message.text}
          role={message.tone === "error" ? "alert" : undefined}
        >
          {message.text}
        </p>
      ))}
    </div>
  );
}
