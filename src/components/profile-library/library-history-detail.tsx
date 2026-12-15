import { useState } from "react";

import { WorkflowFrameChart } from "@/components/workflows/workflow-frame-chart";
import {
  describeGoingBack,
  formatHistoryTime,
  type HistoryEntry,
  type ProfileHistory,
} from "@/lib/profile-history";
import { cn } from "@/lib/utils";
import { buildFramePreviewData } from "@/lib/workflow-frame-preview";
import { getProfileTitle } from "@/lib/workflow-utils";
import { useProfileLibraryUiStore, type ChangeView } from "@/stores/profile-library-ui-store";

import { GoBackAction } from "./go-back-action";
import { LibraryHistoryBadges } from "./library-history-badges";
import { RestoreAction } from "./library-removal-action";
import type { ProfileLibraryView } from "./use-profile-library";

const changeViews: ReadonlyArray<{ key: ChangeView; label: string }> = [
  { key: "this-save", label: "What this save changed" },
  { key: "going-back", label: "Going back changes" },
];

interface LibraryHistoryDetailProps {
  entry: HistoryEntry;
  history: ProfileHistory;
  view: ProfileLibraryView;
}

export function LibraryHistoryDetail({ entry, history, view }: LibraryHistoryDetailProps) {
  // Temporary interaction state: the Step the chart highlights. The parent keys this by entry.
  const [selectedStepIndex, setSelectedStepIndex] = useState(0);
  const { record } = entry;
  const { removed, current } = history;
  const action = removed ? (
    <RestoreAction library={view.library} record={record} removed={removed} />
  ) : current && !entry.badges.includes("Current") && !entry.badges.includes("Removed") ? (
    <GoBackAction view={view} current={current} target={record} />
  ) : null;
  const stepCount = record.profile.steps?.length ?? 0;

  return (
    <section className="flex min-h-0 min-w-0 flex-col" data-testid="history-detail">
      <div className="shrink-0 border-b border-border/30 px-3 py-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <h2 className="min-w-0 truncate font-mono text-[1rem] font-semibold text-foreground">
            {getProfileTitle(record.profile)}
          </h2>
          <LibraryHistoryBadges badges={entry.badges} />
        </div>
        <p className="mt-0.5 truncate font-mono text-[0.7rem] uppercase tracking-[0.06em] text-muted-foreground">
          Saved {formatHistoryTime(record.createdAt)} · {stepCount}{" "}
          {stepCount === 1 ? "Step" : "Steps"}
        </p>
      </div>

      {/* The change list stays a little under 250px so the chart's readout values fit at 1024px. */}
      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_auto] gap-1 p-1 lg:grid-cols-[minmax(0,1fr)_236px] lg:grid-rows-[minmax(0,1fr)]">
        <WorkflowFrameChart
          className="md:p-1.5"
          onSelectFrame={setSelectedStepIndex}
          preview={buildFramePreviewData(record.profile)}
          selectedFrameIndex={selectedStepIndex}
        />
        <HistoryChanges entry={entry} goingBack={describeGoingBack(history, entry)} />
      </div>
      {action ? (
        <div className="flex shrink-0 flex-wrap items-center gap-x-3 border-t border-border/40 px-2 py-1.5">
          {action}
        </div>
      ) : null}
    </section>
  );
}

interface HistoryChangesProps {
  entry: HistoryEntry;
  /** Null when going back isn't offered, which pins the panel to this save. */
  goingBack: string[] | null;
}

function HistoryChanges({ entry, goingBack }: HistoryChangesProps) {
  const storedView = useProfileLibraryUiStore((state) => state.history?.changeView);
  const setChangeView = useProfileLibraryUiStore((state) => state.setChangeView);
  const view: ChangeView = goingBack ? (storedView ?? "this-save") : "this-save";
  const lines = view === "going-back" && goingBack ? goingBack : entry.changes;

  return (
    <div
      className="flex max-h-56 min-h-0 flex-col gap-1.5 rounded-[3px] border border-border/40 bg-panel/40 p-1.5 lg:max-h-none"
      data-testid="history-changes"
    >
      <div className="grid shrink-0 grid-cols-2 gap-1">
        {changeViews.map(({ key, label }) => (
          <button
            aria-pressed={view === key}
            className={cn(
              "min-h-10 rounded-[3px] border px-1.5 py-1 font-mono text-[0.68rem] font-semibold uppercase leading-[0.85rem] tracking-[0.04em] transition disabled:opacity-40",
              view === key
                ? "border-highlight/50 bg-highlight/12 text-highlight"
                : "border-border/50 text-muted-foreground enabled:hover:text-foreground",
            )}
            disabled={key === "going-back" && !goingBack}
            key={key}
            onClick={() => setChangeView(key)}
            type="button"
          >
            {label}
          </button>
        ))}
      </div>

      {lines.length > 0 ? (
        <ul className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {lines.map((line, index) => (
            <li
              className="border-b border-border/20 px-1 py-1 font-mono text-[0.74rem] leading-4 text-foreground last:border-b-0"
              key={`${index}-${line}`}
            >
              {line}
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-1 py-1 font-mono text-[0.74rem] leading-4 text-muted-foreground">
          {view === "going-back" ? "Nothing the machine runs would change." : `${entry.summary}.`}
        </p>
      )}
    </div>
  );
}
