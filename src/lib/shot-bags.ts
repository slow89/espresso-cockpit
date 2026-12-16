import { z } from "zod";

const target = z.object({
  extractionId: z.uuid(),
  version: z.uuid(),
});

export const shotBagChange = z.discriminatedUnion("action", [
  target.extend({ action: z.literal("assign"), bagId: z.uuid(), editId: z.uuid() }),
  target.extend({ action: z.literal("undo"), editId: z.uuid() }),
]);
export type ShotBagChange = z.infer<typeof shotBagChange>;

export const shotBagView = target.extend({
  shotId: z.string().nullable(),
  bagId: z.uuid().nullable(),
  name: z.string().nullable(),
  status: z.enum(["pending", "syncing", "linked", "unassigned", "review", "access", "unconfirmed"]),
  undoId: z.uuid().optional(),
});
export type ShotBagView = z.infer<typeof shotBagView>;
