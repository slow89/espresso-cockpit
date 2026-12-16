import { z } from "zod";

export const bagSelectionSchema = z.object({
  machine: z.string().min(1),
  account: z.string().min(1),
  revision: z.number().int().nonnegative(),
  activeId: z.uuid().nullable(),
  recentIds: z.array(z.uuid()).max(4),
  extracting: z.boolean(),
});

export const bagLibrarySchema = z.discriminatedUnion("status", [
  bagSelectionSchema.extend({
    status: z.literal("ready"),
    customFields: z.array(z.string()).default([]),
    bags: z.array(
      z.object({
        id: z.uuid(),
        name: z.string(),
        roaster: z.string(),
        roastDate: z.string().nullable(),
        imageExpires: z.number().int().positive().optional(),
      }),
    ),
  }),
  z.object({ status: z.enum(["storage", "access"]) }),
]);

export type BagLibrary = z.infer<typeof bagLibrarySchema>;
export const activationSchema = bagSelectionSchema
  .pick({ machine: true, account: true, revision: true })
  .extend({ bagId: z.uuid() });
export type Activation = z.infer<typeof activationSchema>;

export function orderBags({ bags, recentIds }: Extract<BagLibrary, { status: "ready" }>) {
  const remaining = new Map(bags.map((bag) => [bag.id, bag]));
  const recent = [];
  for (const id of recentIds) {
    const bag = remaining.get(id);
    if (bag) {
      recent.push(bag);
      remaining.delete(id);
    }
  }
  return { recent, older: [...remaining.values()] };
}
