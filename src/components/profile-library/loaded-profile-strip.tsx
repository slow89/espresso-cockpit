import { Link } from "@tanstack/react-router";
import { Pencil } from "lucide-react";

import { isLoadedDraft, openLoadedDraft, type ProfileDraft } from "@/lib/profile-draft";
import { removedLoadedRecord } from "@/lib/profile-library";
import { getProfileTitle } from "@/lib/workflow-utils";
import { cn } from "@/lib/utils";
import { selectWaitingDraft, useProfileDraftStore } from "@/stores/profile-draft-store";
import { useProfileLibraryUiStore, type ProfilesSegment } from "@/stores/profile-library-ui-store";

import { LibraryEditAction } from "./library-edit-action";
import { LibraryBadge } from "./library-badge";
import type { ProfileLibraryView } from "./use-profile-library";

const segments: ReadonlyArray<{ key: ProfilesSegment; label: string }> = [
  { key: "library", label: "Library" },
  { key: "setup", label: "Shot setup" },
];

export function LoadedProfileStrip({
  editing,
  library,
  link,
  loaded,
}: Pick<ProfileLibraryView, "editing" | "library" | "link" | "loaded">) {
  const removed = removedLoadedRecord(library, link, loaded);
  const shared = link.record && library.visibleWithTitle(link.record.profile.title).length > 1;
  const waiting = useProfileDraftStore(selectWaitingDraft);
  const resumeLoaded = waiting && isLoadedDraft(waiting, link, loaded, removed);
  const segment = useProfileLibraryUiStore((state) => state.segment);
  const setSegment = useProfileLibraryUiStore((state) => state.setSegment);

  return (
    <header
      className={cn(
        "flex shrink-0 items-center gap-x-3 border-b border-border/40 bg-panel-strong/30 px-2 py-1",
        editing.reason && "flex-wrap",
      )}
      data-testid="profiles-header"
    >
      <div className="flex shrink-0 gap-1">
        {segments.map(({ key, label }) => (
          <button
            aria-pressed={segment === key}
            className={cn(
              "h-10 rounded-[4px] border px-3 font-mono text-[0.74rem] font-semibold uppercase tracking-[0.1em] transition",
              segment === key
                ? "border-primary/30 bg-primary/15 text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
            key={key}
            onClick={() => setSegment(key)}
            type="button"
          >
            {label}
          </button>
        ))}
      </div>

      {waiting && !resumeLoaded ? (
        <WaitingDraftChip waiting={waiting} disabled={editing.disabled} />
      ) : null}

      <div
        className="ml-auto flex min-w-0 items-center gap-2 pr-1"
        data-testid="loaded-profile-strip"
      >
        {loaded ? (
          <span
            aria-hidden
            className="block size-2 shrink-0 rounded-full bg-status-success-foreground shadow-[0_0_6px_rgba(107,231,159,0.5)]"
          />
        ) : null}
        <p className="truncate font-mono text-[0.83rem] font-semibold text-foreground">
          {getStripTitle({ link, loaded })}
        </p>
        {shared ? (
          <span className="shrink-0 font-mono text-[0.83rem] text-muted-foreground">
            · {link.record?.isDefault ? "Bundled" : "Yours"}
          </span>
        ) : null}
        {link.status === "differs" ? (
          <LibraryBadge tone="warning">Differs from saved</LibraryBadge>
        ) : null}
        {link.status === "not-saved" ? <LibraryBadge tone="warning">Not saved</LibraryBadge> : null}
        {resumeLoaded ? <LibraryBadge tone="warning">Draft</LibraryBadge> : null}
        {loaded && link.status !== "unknown" ? (
          <LibraryEditAction
            createDraft={(current) => openLoadedDraft(current, link, loaded, removed)}
            label={resumeLoaded ? "Resume" : "Edit loaded"}
          />
        ) : null}
      </div>
      {editing.reason ? (
        <p className="basis-full py-0.5 text-center font-mono text-xs text-highlight" role="status">
          {editing.reason}
        </p>
      ) : null}
    </header>
  );
}

interface WaitingDraftChipProps {
  disabled: boolean;
  waiting: ProfileDraft;
}

function WaitingDraftChip({ disabled, waiting }: WaitingDraftChipProps) {
  return (
    <Link
      className="flex h-10 min-w-0 max-w-[320px] items-center gap-1.5 rounded-full border border-highlight/50 bg-highlight/10 px-3 font-mono text-[0.74rem] font-semibold text-highlight transition active:bg-highlight/20 aria-disabled:opacity-50"
      disabled={disabled}
      role="link"
      to="/workflows/edit"
    >
      <Pencil aria-hidden className="size-3.5 shrink-0" />
      <span className="truncate">{getProfileTitle(waiting.draft)}</span>
      <span className="shrink-0">· Resume</span>
    </Link>
  );
}

function getStripTitle({ link, loaded }: Pick<ProfileLibraryView, "link" | "loaded">) {
  if (loaded) {
    return getProfileTitle(loaded);
  }

  return link.status === "unknown" ? "Waiting for the Bridge" : "No profile loaded";
}
