import { ChevronRight } from "lucide-react";
import { useState } from "react";

import { WorkflowEmptyState } from "@/components/workflows/workflow-empty-state";
import { openNewDraft } from "@/lib/profile-creation";
import {
  isLinkedRecord,
  libraryChips,
  listLibraryRows,
  type LibraryRow,
} from "@/lib/profile-library";
import { cn } from "@/lib/utils";
import { getProfileTitle } from "@/lib/workflow-utils";
import { selectWaitingRecordId, useProfileDraftStore } from "@/stores/profile-draft-store";
import { useProfileLibraryUiStore } from "@/stores/profile-library-ui-store";

import { ImportProfileDialog } from "./import-profile-dialog";
import { LibraryBadge } from "./library-badge";
import { LibraryEditAction } from "./library-edit-action";
import { LibraryWriteButton } from "./library-write-button";
import type { ProfileLibraryView } from "./use-profile-library";

/**
 * A stable callback ref, so a row scrolls into view only when it becomes the selected one or
 * mounts as it (arriving at the Library, changing chip), and a refetch never moves the list.
 */
export function scrollRowIntoView(row: HTMLElement | null) {
  row?.scrollIntoView({ block: "nearest" });
}

interface LibraryListProps extends Pick<
  ProfileLibraryView,
  "error" | "isPending" | "library" | "link"
> {
  selectedId: string | null;
}

export function LibraryList({ error, isPending, library, link, selectedId }: LibraryListProps) {
  const selectRecord = useProfileLibraryUiStore((state) => state.selectRecord);
  const selectRemoved = useProfileLibraryUiStore((state) => state.selectRemoved);
  const chip = useProfileLibraryUiStore((state) => state.chip);
  const setChip = useProfileLibraryUiStore((state) => state.setChip);
  const draftRecordId = useProfileDraftStore(selectWaitingRecordId);
  // Temporary interaction state: the dialog opens from here and doesn't outlive the tab.
  const [isImportOpen, setIsImportOpen] = useState(false);
  const rows = listLibraryRows(library, chip);
  const [firstRemoved] = library.removed;

  return (
    <section className="flex min-h-0 flex-col border-b border-border/40 bg-panel/60 md:border-b-0 md:border-r">
      <div className="flex shrink-0 items-center justify-end gap-2 border-b border-border/30 px-2 py-1">
        <LibraryEditAction
          createDraft={() => openNewDraft(library)}
          disabled={isPending}
          label="+ New"
        />
        <LibraryWriteButton
          className="h-10 rounded-[3px] px-3 font-mono text-[0.72rem] uppercase tracking-[0.1em]"
          onClick={() => setIsImportOpen(true)}
          size="sm"
          type="button"
          variant="outline"
        >
          Import
        </LibraryWriteButton>
      </div>

      <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-border/30 px-2 py-1.5">
        {libraryChips.map(({ key, label }) => (
          <button
            aria-pressed={chip === key}
            className={cn(
              "h-9 shrink-0 rounded-full border px-2 font-mono text-[0.7rem] font-semibold transition",
              chip === key
                ? "border-highlight/50 bg-highlight/12 text-highlight"
                : "border-border/50 text-muted-foreground hover:text-foreground",
            )}
            key={key}
            onClick={() => setChip(key)}
            type="button"
          >
            {label}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {rows.map((row) => (
          <LibraryListRow
            sameTitle={library.visibleWithTitle(row.record.profile.title).length > 1}
            hasDraft={draftRecordId === row.record.id}
            isLoaded={isLinkedRecord(link, row.record)}
            isSelected={selectedId === row.record.id}
            key={row.record.id}
            onSelect={selectRecord}
            row={row}
          />
        ))}
        {rows.length === 0 ? (
          <div className="p-3">
            <LibraryListEmpty error={error} isPending={isPending} />
          </div>
        ) : null}
        {firstRemoved ? (
          <button
            className="flex min-h-11 w-full items-center justify-between border-b border-border/30 px-3 font-mono text-[0.78rem] font-semibold text-muted-foreground hover:bg-panel-strong/40"
            onClick={() => selectRemoved(firstRemoved.id)}
            type="button"
          >
            Removed ({library.removed.length})
            <ChevronRight aria-hidden className="size-4" />
          </button>
        ) : null}
      </div>

      {isImportOpen ? (
        <ImportProfileDialog library={library} onClose={() => setIsImportOpen(false)} />
      ) : null}
    </section>
  );
}

function LibraryListEmpty({ error, isPending }: Pick<ProfileLibraryView, "error" | "isPending">) {
  if (isPending) {
    return <WorkflowEmptyState body="Reading the Profile Library." title="Loading" />;
  }

  if (error) {
    return <WorkflowEmptyState body={error.message} title="Profiles unavailable" />;
  }

  return <WorkflowEmptyState body="Nothing matches this filter." title="No profiles" />;
}

interface LibraryListRowProps {
  sameTitle?: boolean;
  hasDraft: boolean;
  isLoaded: boolean;
  isSelected: boolean;
  onSelect: (id: string) => void;
  row: LibraryRow;
}

export function LibraryListRow({
  sameTitle,
  hasDraft,
  isLoaded,
  isSelected,
  onSelect,
  row: { depth, record },
}: LibraryListRowProps) {
  return (
    <button
      aria-current={isSelected ? "true" : undefined}
      className={cn(
        "flex min-h-[44px] w-full items-center gap-2 border-b border-border/30 pr-3 text-left transition",
        depth === 0 && "pl-3",
        depth === 1 && "pl-5",
        depth > 1 && "pl-8",
        isSelected ? "bg-primary/15" : "hover:bg-panel-strong/40",
      )}
      data-testid="library-row"
      onClick={() => onSelect(record.id)}
      ref={isSelected ? scrollRowIntoView : undefined}
      type="button"
    >
      {depth > 0 ? (
        <span aria-hidden className="shrink-0 font-mono text-[0.72rem] text-muted-foreground">
          ↳
        </span>
      ) : null}
      <span className="flex size-2 shrink-0">
        {isLoaded ? (
          <>
            <span className="block size-2 rounded-full bg-status-success-foreground shadow-[0_0_4px_rgba(107,231,159,0.5)]" />
            <span className="sr-only">Loaded</span>
          </>
        ) : null}
      </span>
      <span className="min-w-0 flex-1 truncate font-mono text-[0.82rem] font-semibold text-foreground">
        {getProfileTitle(record.profile)}
      </span>
      {sameTitle ? <LibraryBadge tone="warning">Same title</LibraryBadge> : null}
      {hasDraft ? <LibraryBadge tone="warning">Draft</LibraryBadge> : null}
      {record.isDefault ? null : <LibraryBadge tone="muted">Yours</LibraryBadge>}
    </button>
  );
}
