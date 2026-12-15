import { buildProfileLibrary } from "@/lib/profile-library";
import { readImportResponse, replacementTitle, restoreBlocker } from "@/lib/profile-titles";
import { getProfileTitle } from "@/lib/workflow-utils";
import { BridgeClientError, type createBridgeClient } from "@/rest/client";

type BridgeClient = ReturnType<typeof createBridgeClient>;

/** Undo may outlive its original list. Check the current title holders before making a row visible. */
export async function restoreProfile(client: BridgeClient, id: string) {
  const library = buildProfileLibrary(await client.listProfiles(), null);
  const record = library.recordById(id);
  if (!record) throw new BridgeClientError("Profile not found", 404);

  const title = getProfileTitle(record.profile);
  if (restoreBlocker(library, record)) {
    throw new Error(`Another profile is titled ${title}. Rename it first.`);
  }

  const rename = replacementTitle(library, record, "restored");
  if (rename) {
    try {
      await client.updateProfile(id, { ...record.profile, title: rename });
    } catch {
      throw new Error(`Couldn't rename ${title}. Nothing was restored.`);
    }
  }
  await client.setProfileVisibility(id, "visible");
  return { record, rename };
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
