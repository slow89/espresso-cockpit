import { versionBlocker } from "@/lib/profile-history";
import {
  buildProfileLibrary,
  findRevisionRoot,
  linkActiveProfile,
  sameProfile,
  type ProfileLibrary,
} from "@/lib/profile-library";
import { readCreateResponse, type SaveCollision, type SaveDecision } from "@/lib/profile-save";
import type { createBridgeClient } from "@/rest/client";
import type { ProfileRecord, WorkflowProfile } from "@/rest/types";

type BridgeClient = ReturnType<typeof createBridgeClient>;

export type WritableSaveDecision = Exclude<SaveDecision, { kind: "blocked" }>;

export type SaveOutcome =
  | {
      kind: "saved";
      record: ProfileRecord;
      /** The id of the record the Save hid, once it's been hidden. */
      hiddenId: string | null;
      /** The source couldn't be hidden, even on a retry, so both versions are visible. */
      bothVisible: boolean;
    }
  | { kind: "collision"; collision: SaveCollision };

/**
 * Runs a Save's requests. A Revision is two requests and isn't atomic: the `POST`, read for a
 * dedup, then hiding the source, retried once. A dedup skips the hide and writes nothing.
 */
export async function saveProfile(
  client: BridgeClient,
  library: ProfileLibrary,
  decision: WritableSaveDecision,
): Promise<SaveOutcome> {
  if (decision.kind === "update-in-place") {
    const record = await client.updateProfile(decision.recordId, decision.profile);

    return { bothVisible: false, hiddenId: null, kind: "saved", record };
  }

  const { kind, request } = decision;
  const record = await client.createProfile(request);
  const collision = readCreateResponse(library, request, record);

  if (collision) {
    return { collision, kind: "collision" };
  }

  if (kind !== "create-revision") {
    return { bothVisible: false, hiddenId: null, kind: "saved", record };
  }

  const isHidden = await hideWithOneRetry(client, request.parentId);

  return {
    bothVisible: !isHidden,
    hiddenId: isHidden ? request.parentId : null,
    kind: "saved",
    record,
  };
}

/** Retried once. Nothing repairs a failed hide automatically. */
export async function hideWithOneRetry(client: BridgeClient, id: string) {
  const hide = () =>
    client.setProfileVisibility(id, "hidden").then(
      () => true,
      () => false,
    );

  return (await hide()) || hide();
}

export type VersionChange = {
  current: ProfileRecord;
  target: ProfileRecord;
  undo?: boolean;
};

export async function switchVersion(
  client: BridgeClient,
  { current, target, undo }: VersionChange,
  loaded: WorkflowProfile | undefined,
  checkBeforeWrite: () => void,
) {
  // Undo can outlive the History pane. A later save or trial must win over an old toast.
  const [records, manifest, workflow] = await Promise.all([
    client.listProfiles(),
    target.isDefault ? client.getBundledManifest() : null,
    client.getWorkflow(),
  ]);
  const library = buildProfileLibrary(records, manifest);
  const from = library.recordById(current.id);
  const to = library.recordById(target.id);
  if (
    !from ||
    !to ||
    library.classOf(from.id) !== "visible" ||
    library.classOf(to.id) !== "superseded" ||
    findRevisionRoot(library, from).id !== findRevisionRoot(library, to).id ||
    !sameProfile(from.profile, current.profile) ||
    !sameProfile(to.profile, target.profile)
  ) {
    throw new Error("The profile changed. Check History before switching versions.");
  }
  const link = linkActiveProfile(library, workflow.profile);
  if (
    loaded
      ? link.record?.id !== current.id ||
        !workflow.profile ||
        !sameProfile(loaded, workflow.profile)
      : link.record?.id === current.id
  ) {
    throw new Error("The loaded profile changed. Check History before switching versions.");
  }
  const blocker = versionBlocker(library, from, to, undo);
  if (blocker) throw new Error(blocker.reason);

  checkBeforeWrite();
  // Undoing a trip to a Bundled original must recover the operator's own text.
  const { title, author, notes } = from.profile;
  const profile = { ...to.profile, title, author, notes };
  if (!to.isDefault && !(undo && from.isDefault) && !sameProfile(to.profile, profile)) {
    try {
      await client.updateProfile(to.id, profile);
    } catch {
      throw new Error(
        "Couldn't copy the title, author and notes. The current version hasn't changed.",
      );
    }
    checkBeforeWrite();
  }

  const record = await client.setProfileVisibility(to.id, "visible");
  const hidden = await hideWithOneRetry(client, from.id);
  return { record, hidden };
}
