import { ArrowLeft } from "lucide-react";

import {
  formatHistoryTime,
  type HistoryCopy,
  type HistoryEntry,
  type HistoryOrigin,
  type ProfileHistory,
} from "@/lib/profile-history";
import { cn } from "@/lib/utils";
import { useProfileLibraryUiStore } from "@/stores/profile-library-ui-store";

import { LibraryHistoryBadges } from "./library-history-badges";
import { scrollRowIntoView } from "./library-list";

const footnoteClassName = "font-mono text-[0.72rem] leading-4 text-muted-foreground";

interface LibraryHistoryListProps {
  history: ProfileHistory;
  selectedId: string;
}

export function LibraryHistoryList({ history, selectedId }: LibraryHistoryListProps) {
  const closeHistory = useProfileLibraryUiStore((state) => state.closeHistory);

  return (
    <section
      className="flex min-h-0 flex-col border-b border-border/40 bg-panel/60 md:border-b-0 md:border-r"
      data-testid="history-list"
    >
      <button
        className="flex min-h-11 shrink-0 items-center gap-2 border-b border-border/30 px-3 text-left font-mono text-[0.78rem] font-semibold text-foreground transition hover:bg-panel-strong/40"
        onClick={() => closeHistory(history.current?.id ?? null)}
        type="button"
      >
        <ArrowLeft aria-hidden className="size-4 shrink-0" />
        <span className="shrink-0">Profiles</span>{" "}
        <span className="min-w-0 truncate text-muted-foreground">· History of {history.title}</span>
      </button>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {history.entries.map((entry) => (
          <HistoryListEntry
            entry={entry}
            isSelected={entry.record.id === selectedId}
            key={entry.record.id}
          />
        ))}
        <HistoryOriginRow origin={history.origin} />
      </div>
    </section>
  );
}

interface HistoryListEntryProps {
  entry: HistoryEntry;
  isSelected: boolean;
}

function HistoryListEntry({ entry, isSelected }: HistoryListEntryProps) {
  const selectHistoryEntry = useProfileLibraryUiStore((state) => state.selectHistoryEntry);

  return (
    <>
      <button
        aria-current={isSelected ? "true" : undefined}
        className={cn(
          "flex min-h-[52px] w-full flex-col justify-center gap-0.5 border-b border-border/30 px-3 py-1.5 text-left transition",
          isSelected ? "bg-primary/15" : "hover:bg-panel-strong/40",
        )}
        data-testid="history-entry"
        onClick={() => selectHistoryEntry(entry.record.id)}
        ref={isSelected ? scrollRowIntoView : undefined}
        type="button"
      >
        <span className="flex w-full min-w-0 items-center gap-1.5">
          <span className="shrink-0 font-mono text-[0.8rem] font-semibold text-foreground">
            {formatHistoryTime(entry.record.createdAt)}
          </span>
          <LibraryHistoryBadges badges={entry.badges} />
        </span>
        <span className="w-full truncate font-mono text-[0.72rem] text-muted-foreground">
          {entry.summary}
        </span>
      </button>
      {entry.copies.map((copy) => (
        <HistoryCopyRow copy={copy} key={copy.record.id} />
      ))}
    </>
  );
}

interface HistoryCopyRowProps {
  copy: HistoryCopy;
}

function HistoryCopyRow({ copy }: HistoryCopyRowProps) {
  const closeHistory = useProfileLibraryUiStore((state) => state.closeHistory);
  const rowClassName = cn(
    footnoteClassName,
    "flex min-h-10 w-full items-center gap-2 border-b border-border/30 pl-6 pr-3 text-left",
  );
  const label = (
    <>
      <span aria-hidden className="shrink-0">
        ↳
      </span>
      <span className="min-w-0 truncate">
        Copied to <span className="font-semibold text-foreground">{copy.title}</span>
        {copy.isRemoved ? " (removed)" : null}
      </span>
    </>
  );

  if (copy.isRemoved) {
    return (
      <p className={rowClassName} data-testid="history-copy">
        {label}
      </p>
    );
  }

  return (
    <button
      className={cn(rowClassName, "transition hover:bg-panel-strong/40")}
      data-testid="history-copy"
      onClick={() => closeHistory(copy.record.id)}
      type="button"
    >
      {label}
      <span aria-hidden className="ml-auto shrink-0">
        ›
      </span>
    </button>
  );
}

interface HistoryOriginRowProps {
  origin: HistoryOrigin;
}

function HistoryOriginRow({ origin }: HistoryOriginRowProps) {
  const openHistory = useProfileLibraryUiStore((state) => state.openHistory);
  const { source } = origin;

  if (!source) {
    return (
      <p className={cn(footnoteClassName, "px-3 py-3")} data-testid="history-origin">
        {origin.label}
      </p>
    );
  }

  return (
    <button
      className={cn(
        footnoteClassName,
        "flex min-h-10 w-full items-center gap-2 px-3 py-2 text-left transition hover:bg-panel-strong/40 hover:text-foreground",
      )}
      data-testid="history-origin"
      onClick={() => openHistory(source.id, source.id)}
      type="button"
    >
      <span className="min-w-0 flex-1">{origin.label}</span>
      <span aria-hidden className="shrink-0">
        ›
      </span>
    </button>
  );
}
