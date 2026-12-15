import type { ReactNode } from "react";

import { DroppedDraftNotice } from "@/components/profile-library/dropped-draft-notice";
import { LibraryDetail } from "@/components/profile-library/library-detail";
import { LibraryHistoryDetail } from "@/components/profile-library/library-history-detail";
import { LibraryHistoryList } from "@/components/profile-library/library-history-list";
import { LibraryList } from "@/components/profile-library/library-list";
import { RemovedList } from "@/components/profile-library/removed-list";
import { LoadedProfileStrip } from "@/components/profile-library/loaded-profile-strip";
import {
  useProfileLibrary,
  type ProfileLibraryView,
} from "@/components/profile-library/use-profile-library";
import { WorkflowShotSetupPanel } from "@/components/workflows/workflow-shot-setup-panel";
import { buildProfileHistory, resolveHistoryEntry } from "@/lib/profile-history";
import { resolveSelectedRecord } from "@/lib/profile-library";
import { useProfileLibraryUiStore } from "@/stores/profile-library-ui-store";

export function WorkflowsPage() {
  const segment = useProfileLibraryUiStore((state) => state.segment);
  const view = useProfileLibrary();

  return (
    <div className="app-shell flex flex-col overflow-hidden border-b border-border/30 bg-shell">
      <LoadedProfileStrip library={view.library} link={view.link} loaded={view.loaded} />
      <DroppedDraftNotice />

      {segment === "library" ? (
        <ProfileLibraryPanel view={view} />
      ) : (
        <section
          className="min-h-0 flex-1 overflow-y-auto md:overflow-hidden"
          data-testid="shot-setup"
        >
          <WorkflowShotSetupPanel />
        </section>
      )}
    </div>
  );
}

interface ProfileLibraryPanelProps {
  view: ProfileLibraryView;
}

function ProfileLibraryPanel({ view }: ProfileLibraryPanelProps) {
  const { library, link, loaded } = view;
  const openedHistory = useProfileLibraryUiStore((state) => state.history);
  const selectedRecordId = useProfileLibraryUiStore((state) => state.selectedRecordId);
  const removedId = useProfileLibraryUiStore((state) => state.removedId);
  const history = openedHistory ? buildProfileHistory(library, openedHistory.recordId) : null;

  if (openedHistory && history) {
    const entry = resolveHistoryEntry(history, openedHistory.selectedId);

    return (
      <ProfileLibraryLayout>
        <LibraryHistoryList history={history} selectedId={entry.record.id} />
        <LibraryHistoryDetail view={view} entry={entry} history={history} key={entry.record.id} />
      </ProfileLibraryLayout>
    );
  }

  const removed = removedId
    ? (library.removed.find((record) => record.id === removedId) ?? library.removed[0])
    : null;
  const selected = removed ?? resolveSelectedRecord(library, selectedRecordId, link);

  return (
    <ProfileLibraryLayout>
      {removed ? (
        <RemovedList records={library.removed} selectedId={removed.id} />
      ) : (
        <LibraryList
          error={view.error}
          isPending={view.isPending}
          library={library}
          link={link}
          selectedId={selected?.id ?? null}
        />
      )}
      {selected ? (
        <LibraryDetail
          key={selected.id}
          library={library}
          link={link}
          loaded={loaded}
          record={selected}
        />
      ) : null}
    </ProfileLibraryLayout>
  );
}

interface ProfileLibraryLayoutProps {
  children: ReactNode;
}

function ProfileLibraryLayout({ children }: ProfileLibraryLayoutProps) {
  return (
    <div
      className="grid min-h-0 flex-1 grid-rows-[minmax(0,2fr)_minmax(0,3fr)] md:grid-cols-[340px_minmax(0,1fr)] md:grid-rows-[minmax(0,1fr)]"
      data-testid="profile-library"
    >
      {children}
    </div>
  );
}
