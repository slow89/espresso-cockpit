import { Lock, Pencil, Settings2 } from "lucide-react";

import type { ProfileTextField } from "@/lib/profile-draft";
import { cn } from "@/lib/utils";
import type { WorkflowProfile } from "@/rest/types";

interface ProfileSettingsPanelProps {
  draft: WorkflowProfile;
  isLocked: boolean;
  onEdit: (field: ProfileTextField) => void;
}

/** The left column, with Profile settings as its only row so far, and the panel it selects. */
export function ProfileSettingsPanel({ draft, isLocked, onEdit }: ProfileSettingsPanelProps) {
  return (
    <div className="grid min-h-0 flex-1 grid-cols-[236px_minmax(0,1fr)]">
      <aside className="flex min-h-0 flex-col border-r border-border/40 bg-panel-strong/20">
        <div
          aria-current="true"
          className="flex h-10 shrink-0 items-center gap-2 border-b border-border/40 bg-highlight/12 px-2.5 font-mono text-[0.74rem] font-semibold text-foreground shadow-[inset_3px_0_0_rgba(208,169,84,0.9)]"
        >
          <Settings2 aria-hidden className="size-4" />
          Profile settings
        </div>
      </aside>

      <section
        aria-label="Profile settings"
        className="flex min-h-0 flex-col gap-2 overflow-y-auto p-3"
      >
        <SettingsTextRow
          isLocked={isLocked}
          label="Author"
          onEdit={() => onEdit("author")}
          value={draft.author?.trim() || null}
          placeholder="No author"
        />
        <SettingsTextRow
          isLocked={isLocked}
          label="Notes"
          onEdit={() => onEdit("notes")}
          value={draft.notes?.trim() || null}
          placeholder="No notes"
        />
      </section>
    </div>
  );
}

interface SettingsTextRowProps {
  isLocked: boolean;
  label: string;
  onEdit: () => void;
  placeholder: string;
  value: string | null;
}

function SettingsTextRow({ isLocked, label, onEdit, placeholder, value }: SettingsTextRowProps) {
  const Icon = isLocked ? Lock : Pencil;

  return (
    <button
      aria-label={`Edit ${label.toLowerCase()}`}
      className="flex min-h-11 w-full max-w-[560px] items-start gap-3 rounded-[4px] border border-border/50 bg-panel/60 px-3 py-2 text-left transition enabled:active:bg-panel-strong/40 disabled:cursor-not-allowed"
      disabled={isLocked}
      onClick={onEdit}
      type="button"
    >
      <span className="w-16 shrink-0 pt-[1px] font-mono text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
        {label}
      </span>
      <span
        className={cn(
          "min-w-0 flex-1 font-mono text-[0.8rem] leading-5",
          value ? "line-clamp-3 whitespace-pre-line text-foreground" : "text-muted-foreground",
        )}
      >
        {value ?? placeholder}
      </span>
      <Icon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
    </button>
  );
}
