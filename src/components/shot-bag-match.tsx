import { z } from "zod";
import { useBridgeConfigStore } from "@/stores/bridge-config-store";

const messages = {
  pending: "Pending · Waiting for upload ID",
  linked: "Linked in Visualizer",
  review: "Bag conflict · Review in Visualizer",
  access: "Check Visualizer write access",
  unconfirmed: "Not confirmed · Check Visualizer",
};
const matchSchema = z.object({
  name: z.string(),
  roastDate: z.string().nullable(),
  status: z.enum(["pending", "linked", "review", "access", "unconfirmed"]),
});
interface ShotBagMatchProps {
  value: unknown;
}

export function ShotBagMatch({ value }: ShotBagMatchProps) {
  const origin = useBridgeConfigStore((state) => state.gatewayUrl);
  const match = matchSchema.safeParse(value);
  if (origin !== "http://127.0.0.1:18080" || !match.success) return null;
  const { name, roastDate, status } = match.data;
  return (
    <span className="mt-1 block pl-6 text-[0.75rem] leading-4 md:pl-7">
      <span className="block break-words font-medium">
        Brew bag · {name} · {roastDate ?? "Undated"}
      </span>
      <span
        className={
          status === "linked" ? "text-status-success-foreground" : "text-status-warning-foreground"
        }
      >
        {messages[status]}
      </span>
    </span>
  );
}
