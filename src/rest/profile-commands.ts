import type { ProfileLibrary } from "@/lib/profile-library";
import { readCreateResponse, type SaveCollision, type SaveDecision } from "@/lib/profile-save";
import type { createBridgeClient } from "@/rest/client";
import type { ProfileRecord } from "@/rest/types";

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
async function hideWithOneRetry(client: BridgeClient, id: string) {
  const hide = () =>
    client.setProfileVisibility(id, "hidden").then(
      () => true,
      () => false,
    );

  return (await hide()) || hide();
}
