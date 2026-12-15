import { ArrowLeft } from "lucide-react";

import type { ProfileRecord } from "@/rest/types";
import { selectWaitingDraft, useProfileDraftStore } from "@/stores/profile-draft-store";
import { useProfileLibraryUiStore } from "@/stores/profile-library-ui-store";

import { LibraryListRow } from "./library-list";

interface RemovedListProps {
  records: ProfileRecord[];
  selectedId: string;
}

export function RemovedList({ records, selectedId }: RemovedListProps) {
  const selectRemoved = useProfileLibraryUiStore((state) => state.selectRemoved);
  const draftRecordId = useProfileDraftStore((state) => selectWaitingDraft(state)?.source.recordId);

  return (
    <section
      className="flex min-h-0 flex-col border-b border-border/40 bg-panel/60 md:border-b-0 md:border-r"
      data-testid="removed-list"
    >
      <button
        className="flex min-h-11 shrink-0 items-center gap-2 border-b border-border/30 px-3 text-left font-mono text-[0.78rem] font-semibold text-foreground hover:bg-panel-strong/40"
        onClick={() => selectRemoved(null)}
        type="button"
      >
        <ArrowLeft aria-hidden className="size-4" />
        Profiles
        <span className="text-muted-foreground">· Removed ({records.length})</span>
      </button>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {records.map((record) => (
          <LibraryListRow
            hasDraft={draftRecordId === record.id}
            isLoaded={false}
            isSelected={selectedId === record.id}
            key={record.id}
            onSelect={selectRemoved}
            row={{ depth: 0, record }}
          />
        ))}
      </div>
    </section>
  );
}
