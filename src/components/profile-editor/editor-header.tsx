import { useCanGoBack, useNavigate, useRouter } from "@tanstack/react-router";
import { ArrowLeft, Coffee, Pencil } from "lucide-react";

import { LibraryBadge } from "@/components/profile-library/library-badge";
import { Button } from "@/components/ui/button";
import type { ProfileDraft } from "@/lib/profile-draft";
import { getProfileTitle } from "@/lib/workflow-utils";
import type { WorkflowProfile } from "@/rest/types";
import type { useDialIn } from "./use-dial-in";

const headerButtonClassName =
  "h-10 shrink-0 gap-1 rounded-[3px] px-1.5 font-mono text-[0.71rem] uppercase tracking-[0.04em]";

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
  actions: ReturnType<typeof useDialIn>["actions"];
  isTitleLocked: boolean;
  onEditTitle: () => void;
  onSaveAsNew?: () => void;
}

export function EditorHeader({
  badges,
  draft,
  actions,
  isTitleLocked,
  onEditTitle,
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
    <header className="flex min-h-[52px] shrink-0 items-center gap-1.5 max-lg:flex-wrap border-b border-border/40 bg-panel-strong/30 px-2 py-1">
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

      <div className="flex min-w-0 flex-1 items-center gap-1.5 pl-1">
        <button
          aria-label={`Edit title: ${getProfileTitle(draft)}`}
          className="flex min-h-10 min-w-9 shrink-0 max-w-[calc(100%-9.5rem)] items-center gap-1.5 rounded-[4px] px-1.5 text-left transition enabled:active:bg-panel disabled:cursor-not-allowed"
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
        <div className="flex min-w-0 flex-wrap items-center gap-x-1 gap-y-0.5">
          <LibraryBadge tone="muted">{draftLabels[badges.kind]}</LibraryBadge>
          {badges.isLoaded ? <LibraryBadge tone="success">Loaded</LibraryBadge> : null}
          {badges.isBundled ? <LibraryBadge tone="muted">Bundled</LibraryBadge> : null}
          {badges.differsFromSaved ? (
            <LibraryBadge tone="warning">Differs from saved</LibraryBadge>
          ) : null}
          {badges.isUnsaved ? <LibraryBadge tone="warning">Draft</LibraryBadge> : null}
        </div>
      </div>

      <div
        className="flex shrink-0 items-center gap-1 max-lg:w-full max-lg:justify-end lg:max-xl:[&>button]:max-w-[5.5rem] lg:max-xl:[&>button]:whitespace-normal lg:max-xl:[&>button]:text-balance lg:max-xl:[&>button]:leading-tight"
        role="group"
        aria-label="Profile actions"
      >
        {actions.onRevert ? (
          <Button
            className={headerButtonClassName}
            disabled={actions.isRevertDisabled}
            onClick={actions.onRevert}
            size="sm"
            type="button"
            variant="outline"
          >
            Revert to saved
          </Button>
        ) : null}
        {badges.isUnsaved ? (
          <Button
            className={headerButtonClassName}
            disabled={actions.isSaving}
            onClick={actions.onDiscard}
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
            disabled={actions.isSaving || !onSaveAsNew}
            onClick={onSaveAsNew}
            size="sm"
            type="button"
            variant="outline"
          >
            Save as new
          </Button>
        ) : null}
        <Button
          className={headerButtonClassName}
          disabled={actions.isTrialDisabled}
          onClick={actions.onTrial}
          size="sm"
          type="button"
          variant="outline"
        >
          Use for next shot
        </Button>
        {!badges.isLoaded ? (
          <Button
            className={headerButtonClassName}
            disabled={actions.isSaveAndUseDisabled}
            onClick={actions.onSaveAndUse}
            size="sm"
            type="button"
            variant="outline"
          >
            Save &amp; use
          </Button>
        ) : null}
        <Button
          className="h-10 shrink-0 rounded-[3px] px-5 font-mono text-[0.74rem] uppercase tracking-[0.1em]"
          disabled={actions.isSaveDisabled}
          onClick={actions.onSave}
          size="sm"
          type="button"
        >
          Save
        </Button>
      </div>
    </header>
  );
}
