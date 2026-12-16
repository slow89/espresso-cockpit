import { z } from "zod";

export const bagSelectionSchema = z.object({
  machine: z.string().min(1),
  account: z.string().min(1),
  revision: z.number().int().nonnegative(),
  activeId: z.uuid().nullable(),
  recentIds: z.array(z.uuid()).max(4),
  extracting: z.boolean(),
});

const detail = z.string().trim().optional();
export const coffeeDetails = z.object({
  variety: detail,
  country: detail,
  processing: detail,
  roast_level: detail,
  tasting_notes: detail,
  region: detail,
  farm: detail,
  farmer: detail,
  elevation: detail,
  harvest_time: detail,
  quality_score: detail,
  url: detail,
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
        archived: z.boolean().optional(),
        details: coffeeDetails.optional(),
        imageExpires: z.number().int().positive().optional(),
      }),
    ),
  }),
  z.object({ status: z.enum(["storage", "access"]) }),
]);

export type BagLibrary = z.infer<typeof bagLibrarySchema>;
export type LibraryBag = Extract<BagLibrary, { status: "ready" }>["bags"][number];
export const activationSchema = bagSelectionSchema
  .pick({ machine: true, account: true, revision: true })
  .extend({ bagId: z.uuid() });
export type Activation = z.infer<typeof activationSchema>;

export function orderBags({ bags, recentIds }: Extract<BagLibrary, { status: "ready" }>) {
  const remaining = new Map(bags.filter((bag) => !bag.archived).map((bag) => [bag.id, bag]));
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
