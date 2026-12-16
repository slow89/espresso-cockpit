import { useMutation, useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { type Activation, bagLibrarySchema, bagSelectionSchema } from "@/lib/bags";
import { saveResultSchema, type ManualBag, type SavedBag } from "@/lib/manual-bag";
import { queryClient } from "@/rest/query-client";
import { useBridgeConfigStore } from "@/stores/bridge-config-store";
import { useMachineStore } from "@/stores/machine-store";

function simulatedBags(origin: string) {
  return (
    import.meta.env.DEV &&
    import.meta.env.VITE_FAKE_BAGS === "true" &&
    origin === "http://127.0.0.1:18080"
  );
}

export function useBagLibrary() {
  const origin = useBridgeConfigStore((state) => state.gatewayUrl);
  const live = useMachineStore((state) => state.liveConnection === "live");
  const simulated = simulatedBags(origin);
  const query = useQuery(
    {
      queryKey: ["bridge", origin, "bags", live],
      enabled: simulated && live,
      queryFn: async () => {
        if (!import.meta.env.DEV || !simulatedBags(origin))
          throw new Error("Shared bags unavailable");
        const response = await fetch(`${origin}/__control/bags`, {
          cache: "no-store",
          signal: AbortSignal.timeout(5000),
        });
        if (!response.ok) throw new Error("Cannot read shared bags");
        return bagLibrarySchema.parse(await response.json());
      },
      gcTime: 0,
      staleTime: 0,
      retry: false,
      refetchOnWindowFocus: "always",
      refetchOnReconnect: "always",
      refetchInterval: 2000,
    },
    queryClient,
  );
  const data = simulated && live && !query.isError && !query.isPaused ? query.data : undefined;
  return {
    origin,
    simulated,
    data,
    loading: simulated && live && query.isLoading,
    refresh: query.refetch,
  };
}

export function useActivateBag(origin: string) {
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (input: Activation) => {
      if (!import.meta.env.DEV || !simulatedBags(origin))
        throw new Error("Shared bags unavailable");
      const response = await fetch(`${origin}/__control/bags`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
        signal: AbortSignal.timeout(5000),
      });
      if (
        !response.ok ||
        !z.object({ accepted: z.boolean() }).parse(await response.json()).accepted
      ) {
        throw new Error("Switch not confirmed");
      }
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["bridge", origin, "bags"] }),
  });
}

const readbackSchema = bagSelectionSchema.omit({ recentIds: true }).extend({
  id: z.uuid(),
  roaster_id: z.uuid(),
  choiceVersion: z.number().int(),
});

async function manualRequest(origin: string, path: string, body?: ManualBag) {
  if (!import.meta.env.DEV || !simulatedBags(origin)) throw new Error("Manual entry unavailable");
  const response = await fetch(`${origin}/__control/manual-bags${path}`, {
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
    ...(body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {}),
  });
  if (!response.ok) throw new Error("Cannot confirm bag");
  return response.json();
}

export function saveManualBag(origin: string, draft: ManualBag) {
  return manualRequest(origin, "", draft).then((result) => saveResultSchema.parse(result));
}

export async function readSavedBag(
  origin: string,
  saved: SavedBag,
  scope: Pick<Activation, "machine" | "account">,
) {
  const current = readbackSchema.parse(await manualRequest(origin, `/${saved.bagId}`));
  if (
    current.id !== saved.bagId ||
    current.roaster_id !== saved.roasterId ||
    current.machine !== scope.machine ||
    current.account !== scope.account
  )
    throw new Error("Bag changed");
  return current;
}
