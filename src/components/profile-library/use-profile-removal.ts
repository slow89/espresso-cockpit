import { useMutation, useQueryClient } from "@tanstack/react-query";

import { listLibraryRows, type ProfileLibrary } from "@/lib/profile-library";
import { showProfileToast } from "@/lib/toast";
import { getProfileTitle } from "@/lib/workflow-utils";
import { BridgeClientError, createBridgeClient } from "@/rest/client";
import { bridgeQueryKeys, getGatewayOrigin } from "@/rest/queries";
import type { ProfileRecord } from "@/rest/types";
import { useProfileLibraryUiStore } from "@/stores/profile-library-ui-store";

type Change = {
  action: "remove" | "restore";
  record: ProfileRecord;
  isLoaded?: boolean;
  undo?: boolean;
};

export function useProfileRemoval(library: ProfileLibrary) {
  const cache = useQueryClient();
  const origin = getGatewayOrigin();

  const mutation = useMutation({
    mutationFn: async ({ action, record }: Change) => {
      const client = createBridgeClient(origin);
      if (action === "restore") {
        await client.setProfileVisibility(record.id, "visible");
      } else {
        await client.removeProfile(record.id);
      }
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
    onSuccess: (_, { action, record, isLoaded, undo }) => {
      const ui = useProfileLibraryUiStore.getState();
      const restoring = action === "restore";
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
        showProfileToast(`${verb} ${getProfileTitle(record.profile)}${note}`, () => {
          mutation.mutate({ action: restoring ? "remove" : "restore", record, undo: true });
        });
      }
    },
  });

  return mutation;
}
