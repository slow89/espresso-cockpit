import { summarizeChanges } from "@/lib/profile-changes";
import {
  collectRevisions,
  findForkSource,
  findRevisionRoot,
  findVisibleVersion,
  getCreatedAtMs,
  hasRevisionMarker,
  normalizeTitle,
  type ProfileLibrary,
  type RecordClass,
} from "@/lib/profile-library";
import { getProfileTitle } from "@/lib/workflow-utils";
import type { ProfileRecord } from "@/rest/types";

export type HistoryBadge = "Current" | "Bundled" | "Retired" | "Removed";

export type HistoryCopy = {
  /** Shown, but there's no Library row to select. */
  isRemoved: boolean;
  /** The Library row to select: the Fork lineage's visible record, or the Fork itself when none is. */
  record: ProfileRecord;
  title: string;
};

export type HistoryEntry = {
  badges: HistoryBadge[];
  /** Against the record this one was saved from. Empty when there's none. */
  changes: string[];
  /** Forks saved from this record, oldest first. */
  copies: HistoryCopy[];
  record: ProfileRecord;
  summary: string;
};

export type HistoryOrigin = {
  label: string;
  /** Set only for a Fork: the record it was copied from, whose History the origin opens. */
  source: ProfileRecord | null;
};

export type ProfileHistory = {
  /** The opened record when it's visible, else the newest visible entry. */
  current: ProfileRecord | null;
  removed: ProfileRecord | null;
  /** Newest first by `createdAt`, since a title edit keeps the id and moves only `updatedAt`. */
  entries: HistoryEntry[];
  origin: HistoryOrigin;
  title: string;
};

/** In display order. */
const historyBadges: ReadonlyArray<{
  applies: (record: ProfileRecord, recordClass: RecordClass | undefined) => boolean;
  badge: HistoryBadge;
}> = [
  { applies: (_, recordClass) => recordClass === "visible", badge: "Current" },
  { applies: (record) => Boolean(record.isDefault), badge: "Bundled" },
  { applies: (_, recordClass) => recordClass === "retired", badge: "Retired" },
  { applies: (_, recordClass) => recordClass === "removed", badge: "Removed" },
];

const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * The versions of the profile `recordId` belongs to: every record joined to it by Revision edges,
 * branches included. Null when the record isn't in the library, as after a refetch removed it.
 */
export function buildProfileHistory(
  library: ProfileLibrary,
  recordId: string,
): ProfileHistory | null {
  const opened = library.recordById(recordId);

  if (!opened) {
    return null;
  }

  const root = findRevisionRoot(library, opened);
  const records = collectRevisions(library, root).sort(compareNewestFirst);
  const memberIds = new Set(records.map((record) => record.id));
  const isVisible = (record: ProfileRecord) => library.classOf(record.id) === "visible";
  const removed = library.classOf(opened.id) === "removed" ? opened : null;
  const current = isVisible(opened) ? opened : (records.find(isVisible) ?? null);

  return {
    current,
    removed,
    entries: records.map((record) => buildEntry(library, record, memberIds)),
    origin: describeOrigin(library, root),
    title: getProfileTitle((removed ?? current ?? records[0]).profile),
  };
}

function buildEntry(
  library: ProfileLibrary,
  record: ProfileRecord,
  memberIds: Set<string>,
): HistoryEntry {
  const previous =
    hasRevisionMarker(record) &&
    record.parentId !== record.id &&
    memberIds.has(record.parentId ?? "")
      ? library.recordById(record.parentId)
      : undefined;
  const changes = previous ? summarizeChanges(previous.profile, record.profile) : [];
  const recordClass = library.classOf(record.id);

  return {
    badges: historyBadges
      .filter(({ applies }) => applies(record, recordClass))
      .map(({ badge }) => badge),
    changes,
    copies: library
      .childrenOf(record.id)
      .filter((child) => child.id !== record.id && !child.isDefault && !hasRevisionMarker(child))
      .sort(compareOldestFirst)
      .map((fork) => describeCopy(library, fork)),
    record,
    summary: summarizeEntry(record, previous, changes),
  };
}

function summarizeEntry(
  record: ProfileRecord,
  previous: ProfileRecord | undefined,
  changes: string[],
) {
  if (!previous) {
    return record.isDefault ? "Bundled original" : "First version";
  }

  if (changes.length === 0) {
    return "No change to what the machine runs";
  }

  return changes.length > 1 ? `${changes[0]} +${changes.length - 1} more` : changes[0];
}

function describeCopy(library: ProfileLibrary, fork: ProfileRecord): HistoryCopy {
  const visible = findVisibleVersion(library, fork);
  const record = visible ?? fork;

  return { isRemoved: !visible, record, title: getProfileTitle(record.profile) };
}

function describeOrigin(library: ProfileLibrary, root: ProfileRecord): HistoryOrigin {
  if (root.isDefault) {
    return { label: `Bundled with the Bridge as ${getProfileTitle(root.profile)}`, source: null };
  }

  const source = findForkSource(library, root);

  if (source) {
    const version = findVisibleVersion(library, source, root) ?? source;

    return {
      label: `Copied from ${getProfileTitle(version.profile)}, version of ${formatHistoryDay(source.createdAt)}`,
      source,
    };
  }

  return { label: `Created ${formatHistoryDay(root.createdAt)}`, source: null };
}

/**
 * What going back to `entry` would change from the current record. Null when going back isn't
 * offered: `entry` is current, or nothing is. A Bundled original keeps its own title and notes,
 * so those changes are listed too.
 */
export function describeGoingBack(history: ProfileHistory, entry: HistoryEntry): string[] | null {
  const current = history.removed ?? history.current;
  const target = entry.record;

  if (!current || current.id === target.id) {
    return null;
  }

  const changes = summarizeChanges(current.profile, target.profile);

  if (!target.isDefault) {
    return changes;
  }

  return [
    ...((current.profile.title ?? "") === (target.profile.title ?? "")
      ? []
      : [`Title ${getProfileTitle(current.profile)} → ${getProfileTitle(target.profile)}`]),
    ...((current.profile.notes ?? "") === (target.profile.notes ?? "")
      ? []
      : ["Notes change to the Bundled notes"]),
    ...changes,
  ];
}

/** The operator's pick while it's still a version here, otherwise the current one. */
export function resolveHistoryEntry(history: ProfileHistory, selectedId: string): HistoryEntry {
  const byId = (id: string | undefined) => history.entries.find((entry) => entry.record.id === id);

  return byId(selectedId) ?? byId(history.current?.id) ?? history.entries[0];
}

/** "2 Sep", in local time. The month table is fixed because ICU versions disagree on "Sep". */
export function formatHistoryDay(iso: string | null | undefined) {
  const date = parseDate(iso);

  return date ? `${date.getDate()} ${months[date.getMonth()]}` : "Unknown date";
}

/** "12 Oct, 07:40", in local time. */
export function formatHistoryTime(iso: string | null | undefined) {
  const date = parseDate(iso);

  if (!date) {
    return "Unknown date";
  }

  const time = [date.getHours(), date.getMinutes()]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");

  return `${formatHistoryDay(iso)}, ${time}`;
}

function parseDate(iso: string | null | undefined) {
  const date = new Date(iso ?? "");

  return Number.isNaN(date.getTime()) ? null : date;
}

function compareNewestFirst(left: ProfileRecord, right: ProfileRecord) {
  return getCreatedAtMs(right) - getCreatedAtMs(left) || left.id.localeCompare(right.id);
}

function compareOldestFirst(left: ProfileRecord, right: ProfileRecord) {
  return getCreatedAtMs(left) - getCreatedAtMs(right) || left.id.localeCompare(right.id);
}

export function versionBlocker(
  library: ProfileLibrary,
  current: ProfileRecord,
  target: ProfileRecord,
  undo = false,
) {
  if (library.classOf(target.id) === "retired") {
    const filename = target.metadata?.filename;
    const replacement = filename
      ? library.visible.find((record) => record.isDefault && record.metadata?.filename === filename)
      : undefined;
    return {
      kind: "retired" as const,
      reason: "A Bridge update replaced this version",
      link: replacement,
      label: replacement && `Current Bundled version: ${getProfileTitle(replacement.profile)} ›`,
    };
  }

  if (target.isDefault || (undo && current.isDefault)) {
    const holder = library.visible.find(
      (record) =>
        record.id !== current.id &&
        normalizeTitle(record.profile.title) === normalizeTitle(target.profile.title),
    );
    if (holder) {
      const reason = `Another profile is titled ${getProfileTitle(holder.profile)}`;
      return { kind: "clash" as const, reason, link: holder, label: reason + " ›" };
    }
  }

  return null;
}
