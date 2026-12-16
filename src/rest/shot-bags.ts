import { useMutation, useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { shotBagView, type ShotBagChange } from "@/lib/shot-bags";
import { simulatedBags, useBagLibrary } from "@/rest/bags";
import { queryClient } from "@/rest/query-client";

const key = (origin: string) => ["bridge", origin, "shot-bags"];

async function request(origin: string, change?: ShotBagChange) {
  if (!import.meta.env.DEV || !simulatedBags(origin)) throw new Error("Simulator unavailable");
  const response = await fetch(origin + "/__control/shot-bags", {
    cache: "no-store",
    redirect: "error",
    credentials: "omit",
    signal: AbortSignal.timeout(5000),
    ...(change
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(change),
        }
      : {}),
  });
  if (!response.ok) throw new Error("Cannot verify shot bag");
  return response.json();
}

export function useShotBags() {
  const { data: library, origin, simulated } = useBagLibrary();
  const query = useQuery(
    {
      queryKey: key(origin),
      enabled: simulated && library?.status === "ready",
      queryFn: async () => shotBagView.array().parse(await request(origin)),
      gcTime: 0,
      staleTime: 0,
      retry: false,
      refetchInterval: 1000,
      refetchOnWindowFocus: "always",
    },
    queryClient,
  );
  if (library?.status !== "ready" || !query.data || query.isError || query.isPaused) return;
  return { library, origin, views: new Map(query.data.map((view) => [view.extractionId, view])) };
}

export function useChangeShotBag(origin: string) {
  return useMutation({
    retry: false,
    networkMode: "always",
    mutationFn: async (change: ShotBagChange) => {
      const result = z.object({ accepted: z.boolean() }).parse(await request(origin, change));
      if (!result.accepted) throw new Error("Change not confirmed");
    },
    onSettled: () =>
      Promise.all(
        [key(origin), ["bridge", origin, "bags"]].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      ),
  });
}
