import { buildProfileLibrary, findRevisionRoot, sameProfile } from "@/lib/profile-library";
import { readImportResponse, replacementTitle, restoreBlocker } from "@/lib/profile-titles";
import { getProfileTitle } from "@/lib/workflow-utils";
import { BridgeClientError, type createBridgeClient } from "@/rest/client";
import { hideWithOneRetry } from "@/rest/profile-commands";
import type { ProfileRecord } from "@/rest/types";

type BridgeClient = ReturnType<typeof createBridgeClient>;

/** Undo may outlive its original list. Check the current title holders before making a row visible. */
export async function restoreProfile(
  client: BridgeClient,
  target: ProfileRecord,
  removed?: ProfileRecord,
) {
  const [records, manifest] = await Promise.all([
    client.listProfiles(),
    removed && target.isDefault ? client.getBundledManifest() : null,
  ]);
  const library = buildProfileLibrary(records, manifest);
  const record = library.recordById(target.id);
  if (!record) throw new BridgeClientError("Profile not found", 404);

  const source = library.recordById(removed?.id ?? record.id);
  const switching = removed && removed.id !== target.id;
  if (
    !source ||
    (removed && library.classOf(source.id) !== "removed") ||
    (switching &&
      (library.classOf(record.id) !== "superseded" ||
        findRevisionRoot(library, source).id !== findRevisionRoot(library, record).id ||
        !sameProfile(source.profile, removed.profile) ||
        !sameProfile(record.profile, target.profile)))
  ) {
    throw new Error("The profile changed. Check History before restoring.");
  }

  if (restoreBlocker(library, record)) {
    throw new Error(
      `Another profile is titled ${getProfileTitle(record.profile)}. Rename it first.`,
    );
  }

  const { title, author, notes } = source.profile;
  const rename = record.isDefault ? null : replacementTitle(library, source, "restored");
  const profile = { ...record.profile, title: rename ?? title, author, notes };
  if (!record.isDefault && !sameProfile(record.profile, profile)) {
    try {
      await client.updateProfile(record.id, profile);
    } catch {
      const failure = switching
        ? "Couldn't copy the title, author and notes"
        : `Couldn't rename ${getProfileTitle(source.profile)}`;
      throw new Error(`${failure}. Nothing was restored.`);
    }
  }
  const restored = await client.setProfileVisibility(record.id, "visible");
  if (switching && !(await hideWithOneRetry(client, source.id))) {
    throw new Error("Restored this version, but the previous version is still in Removed.");
  }
  return {
    record,
    rename,
    switching,
    title: getProfileTitle(restored.profile),
  };
}

export async function importProfile(client: BridgeClient, shareCode: string) {
  const before = buildProfileLibrary(await client.listProfiles(), null);
  const { workflowResult: record } = await client.importVisualizerProfile(shareCode);
  const result = readImportResponse(before, record);
  const title = getProfileTitle(record.profile);

  if (result.kind !== "added") {
    const removed = result.kind === "removed";
    return {
      message: `Already in your library as ${title}${removed ? " (removed)" : ""}`,
      removed: removed ? record : null,
    };
  }

  if (!result.rename) return { message: `Imported ${title}.`, removed: null };
  try {
    await client.updateProfile(record.id, { ...record.profile, title: result.rename });
    return { message: `Imported as ${result.rename}`, removed: null };
  } catch {
    // The plugin already added it. Never retry the import or imply that nothing was written.
    return { message: `Imported ${title}. Another profile has this title.`, removed: null };
  }
}
