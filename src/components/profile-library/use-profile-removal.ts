import { useMutation, useQueryClient } from "@tanstack/react-query";

import {
  buildProfileLibrary,
  listLibraryRows,
  normalizeTitle,
  type ProfileLibrary,
} from "@/lib/profile-library";
import { showProfileToast } from "@/lib/toast";
import { getProfileTitle } from "@/lib/workflow-utils";
import { BridgeClientError, createBridgeClient } from "@/rest/client";
import { restoreProfile } from "@/rest/profile-transfers";
import { bridgeQueryKeys, getGatewayOrigin } from "@/rest/queries";
import type { ProfileRecord } from "@/rest/types";
import { useProfileLibraryUiStore } from "@/stores/profile-library-ui-store";

type Change = {
  action: "remove" | "restore" | { undoHide: readonly ProfileRecord[] };
  record: ProfileRecord;
  removed?: ProfileRecord;
  isLoaded?: boolean;
  undo?: boolean;
  undoRename?: boolean;
};

export function useProfileRemoval(library: ProfileLibrary) {
  const cache = useQueryClient();
  const origin = getGatewayOrigin();

  const mutation = useMutation({
    mutationFn: async ({ action, record, removed, undoRename }: Change) => {
      const client = createBridgeClient(origin);
      if (action === "restore") {
        return restoreProfile(client, record, removed);
      }

      if (action !== "remove") {
        const latest = buildProfileLibrary(await client.listProfiles(), null);
        const hidden = latest.recordById(record.id);
        const holders = latest.visibleWithTitle(record.profile.title);
        if (
          !hidden?.isDefault ||
          hidden.visibility !== "hidden" ||
          normalizeTitle(hidden.profile.title) !== normalizeTitle(record.profile.title) ||
          holders.some((holder) => !action.undoHide.some((prior) => prior.id === holder.id))
        ) {
          throw new Error("Profiles changed. Check Removed before restoring.");
        }
        await client.setProfileVisibility(record.id, "visible");
        return null;
      }

      await client.removeProfile(record.id);
      if (undoRename) {
        // Remove first so the original name never clashes while visible.
        const { profile } = await client.getProfile(record.id);
        await client.updateProfile(record.id, { ...profile, title: record.profile.title });
      }
      return null;
    },
    onSettled: () => cache.invalidateQueries({ queryKey: bridgeQueryKeys.profiles(origin) }),
    onError: (error, { record }) => {
      const missing =
        error instanceof BridgeClientError &&
        (error.status === 404 ||
          ((error.status === 400 || error.status === 500) && /not found/i.test(error.message)));
      showProfileToast(
        missing ? `${getProfileTitle(record.profile)} was already removed` : error.message,
      );
    },
    onSuccess: (restored, { action, record, isLoaded, undo }) => {
      const ui = useProfileLibraryUiStore.getState();
      const restoring = action !== "remove";
      if (restoring) {
        ui.setChip("all");
        ui.selectRecord(record.id);
      } else if (!undo) {
        const rows = listLibraryRows(library, ui.chip);
        const index = rows.findIndex((row) => row.record.id === record.id);
        const next = rows[index + 1] ?? rows[index - 1];
        if (next) {
          ui.selectRecord(next.record.id);
        }
      }

      if (!undo) {
        const verb = restoring ? "Restored" : record.isDefault ? "Hid" : "Deleted";
        const note = isLoaded ? " · still loaded for the next shot" : "";
        const title = restored?.title ?? getProfileTitle(record.profile);
        const message = restored?.rename
          ? `Restored as ${restored.rename}`
          : `${verb} ${title}${note}`;
        if (restored?.switching) {
          showProfileToast(message);
          return;
        }
        showProfileToast(message, () => {
          mutation.mutate({
            action: restoring
              ? "remove"
              : record.isDefault
                ? { undoHide: library.visibleWithTitle(record.profile.title) }
                : "restore",
            record: restored?.record ?? record,
            undo: true,
            undoRename: Boolean(restored?.rename),
          });
        });
      }
    },
  });

  return mutation;
}
