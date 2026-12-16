import { create } from "zustand";
import { persist } from "zustand/middleware";

import { bookmarkGateway } from "@/lib/bag-link";
import { env } from "@/lib/env";
import { normalizeGatewayUrl } from "@/rest/client";

export const phoneGateway = typeof window !== "undefined" ? bookmarkGateway(window.location) : null;

function getDefaultGatewayUrl() {
  if (phoneGateway) return phoneGateway;
  if (typeof window !== "undefined" && window.location.port === "8080") {
    return window.location.origin;
  }

  return env.VITE_BRIDGE_URL ?? "http://localhost:8080";
}

interface BridgeConfigState {
  gatewayUrl: string;
  setGatewayUrl: (url: string) => void;
}

export const useBridgeConfigStore = create<BridgeConfigState>()(
  persist(
    (set) => ({
      gatewayUrl: normalizeGatewayUrl(getDefaultGatewayUrl()),
      setGatewayUrl: (url) =>
        set({
          gatewayUrl: normalizeGatewayUrl(url),
        }),
    }),
    {
      name: "espresso-cockpit-config",
      skipHydration: Boolean(phoneGateway),
    },
  ),
);
