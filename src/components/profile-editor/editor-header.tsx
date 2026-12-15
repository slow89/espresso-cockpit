import { useCanGoBack, useNavigate, useRouter } from "@tanstack/react-router";
import { ArrowLeft, Coffee, Pencil } from "lucide-react";

import { LibraryBadge } from "@/components/profile-library/library-badge";
import { Button } from "@/components/ui/button";
import type { ProfileDraft } from "@/lib/profile-draft";
import { getProfileTitle } from "@/lib/workflow-utils";
import type { WorkflowProfile } from "@/rest/types";

const headerButtonClassName =
  "h-10 shrink-0 gap-1.5 rounded-[3px] px-3 font-mono text-[0.74rem] uppercase tracking-[0.1em]";

const draftLabels = { edit: "Editing", fork: "Copy", new: "New" };

export interface EditorBadges {
  kind: ProfileDraft["kind"];
  differsFromSaved: boolean;
  isBundled: boolean;
  isLoaded: boolean;
  isUnsaved: boolean;
}

interface EditorHeaderProps {
  badges: EditorBadges;
  draft: WorkflowProfile;
  /** A Save is writing the changes, so they can't be discarded. */
  isSaving: boolean;
  isSaveDisabled: boolean;
  isTitleLocked: boolean;
  onDiscard: () => void;
  onEditTitle: () => void;
  onSave: () => void;
  onSaveAsNew?: () => void;
}

export function EditorHeader({
  badges,
  draft,
  isSaving,
  isSaveDisabled,
  isTitleLocked,
  onDiscard,
  onEditTitle,
  onSave,
  onSaveAsNew,
}: EditorHeaderProps) {
  const navigate = useNavigate();
  const router = useRouter();
  const canGoBack = useCanGoBack();

  // The editor is only opened from the Library, so going back lands there, just as Android back
  // does. A tab that started on the editor has nothing to go back to.
  function returnToLibrary() {
    if (canGoBack) {
      router.history.back();
    } else {
      void navigate({ replace: true, to: "/workflows" });
    }
  }

  return (
    <header className="flex min-h-[52px] shrink-0 items-center gap-1.5 border-b border-border/40 bg-panel-strong/30 px-2 py-1">
      <Button
        className={headerButtonClassName}
        onClick={returnToLibrary}
        size="sm"
        type="button"
        variant="ghost"
      >
        <ArrowLeft aria-hidden className="size-4" />
        Library
      </Button>
      <Button
        className={headerButtonClassName}
        onClick={() => void navigate({ to: "/" })}
        size="sm"
        type="button"
        variant="ghost"
      >
        <Coffee aria-hidden className="size-4" />
        Brew
      </Button>

      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-0.5 pl-1">
        <button
          aria-label={`Edit title: ${getProfileTitle(draft)}`}
          className="flex min-h-10 min-w-9 items-center gap-1.5 rounded-[4px] px-1.5 text-left transition enabled:active:bg-panel disabled:cursor-not-allowed"
          disabled={isTitleLocked}
          onClick={onEditTitle}
          type="button"
        >
          <span className="truncate font-mono text-[0.92rem] font-semibold text-foreground">
            {getProfileTitle(draft)}
          </span>
          {isTitleLocked ? null : (
            <Pencil aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          )}
        </button>
        <LibraryBadge tone="muted">{draftLabels[badges.kind]}</LibraryBadge>
        {badges.isLoaded ? <LibraryBadge tone="success">Loaded</LibraryBadge> : null}
        {badges.differsFromSaved ? (
          <LibraryBadge tone="warning">Differs from saved</LibraryBadge>
        ) : null}
        {badges.isBundled ? <LibraryBadge tone="muted">Bundled</LibraryBadge> : null}
        {badges.isUnsaved ? <LibraryBadge tone="warning">Draft</LibraryBadge> : null}
      </div>

      {badges.isUnsaved ? (
        <Button
          className={headerButtonClassName}
          disabled={isSaving}
          onClick={onDiscard}
          size="sm"
          type="button"
          variant="outline"
        >
          Discard changes
        </Button>
      ) : null}
      {badges.kind === "edit" ? (
        <Button
          className={headerButtonClassName}
          disabled={isSaving || !onSaveAsNew}
          onClick={onSaveAsNew}
          size="sm"
          type="button"
          variant="outline"
        >
          Save as new
        </Button>
      ) : null}
      <Button
        className="h-10 shrink-0 rounded-[3px] px-5 font-mono text-[0.74rem] uppercase tracking-[0.1em]"
        disabled={isSaveDisabled}
        onClick={onSave}
        size="sm"
        type="button"
      >
        Save
      </Button>
    </header>
  );
}
