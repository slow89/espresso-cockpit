import { normalizeTitle, type ProfileLibrary } from "@/lib/profile-library";
import { getProfileTitle } from "@/lib/workflow-utils";
import type { ProfileRecord } from "@/rest/types";

function titleHolder(library: ProfileLibrary, record: ProfileRecord) {
  const title = normalizeTitle(record.profile.title);
  return library.visible.find(
    (other) => other.id !== record.id && normalizeTitle(other.profile.title) === title,
  );
}

export function restoreBlocker(library: ProfileLibrary, record: ProfileRecord) {
  return record.isDefault ? titleHolder(library, record) : undefined;
}

/** Only a clash gets a suffix. Removed and superseded records never reserve a name. */
export function replacementTitle(
  library: ProfileLibrary,
  record: ProfileRecord,
  suffix: "restored" | "imported",
) {
  if (!titleHolder(library, record)) return null;

  const taken = new Set(library.visible.map((other) => normalizeTitle(other.profile.title)));
  const title = getProfileTitle(record.profile);
  for (let n = 1; ; n++) {
    const candidate = `${title} (${suffix}${n === 1 ? "" : ` ${n}`})`;
    if (!taken.has(normalizeTitle(candidate))) return candidate;
  }
}

/** As for Save, membership before the POST proves the record predates it without comparing clocks. */
export function readImportResponse(before: ProfileLibrary, record: ProfileRecord) {
  if (record.visibility === "hidden" || record.visibility === "deleted") {
    return { kind: "removed" } as const;
  }
  if (record.isDefault || before.recordById(record.id)) {
    return { kind: "existing" } as const;
  }
  return { kind: "added", rename: replacementTitle(before, record, "imported") } as const;
}
