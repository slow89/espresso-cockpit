import { z } from "zod";
import { activationSchema, coffeeDetails } from "./bags";

const name = z
  .string()
  .trim()
  .min(1)
  .transform((value) => value.replace(/\s+/g, " "));
const detail = z.string().trim().optional();

export const manualBagSchema = activationSchema.omit({ bagId: true }).extend({
  roaster: name,
  coffee: z.strictObject({
    name,
    image: z
      .string()
      .max(6_000_000)
      .regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/)
      .optional(),
    ...coffeeDetails.shape,
    roast_date: z.iso.date().optional(),
    notes: detail,
    place_of_purchase: detail,
    metadata: z.record(z.string(), z.string()).optional(),
  }),
});
export type ManualBag = z.infer<typeof manualBagSchema>;

export function parseBagForm(
  form: FormData,
  metadata: Record<string, string>,
  { machine, account, revision }: Pick<ManualBag, "machine" | "account" | "revision">,
) {
  const { roaster, ...coffee } = Object.fromEntries(
    [...form].filter(([, value]) => String(value).trim()),
  );
  form.delete("image");
  return manualBagSchema.safeParse({
    machine,
    account,
    revision,
    roaster,
    coffee: {
      ...coffee,
      metadata: Object.fromEntries(Object.entries(metadata).filter(([, value]) => value.trim())),
    },
  });
}

export const savedBagSchema = z.object({
  status: z.literal("saved"),
  bagId: z.uuid(),
  roasterId: z.uuid(),
  choiceVersion: z.number().int(),
});
export type SavedBag = z.infer<typeof savedBagSchema>;
export const saveResultSchema = z.union([
  savedBagSchema,
  z.object({ status: z.enum(["duplicate", "unavailable", "unsupported", "failed"]) }),
]);

export function mergeBagMetadata(
  current: Record<string, unknown>,
  edits: Record<string, string>,
  fields: string[],
) {
  if (Object.keys(edits).some((key) => !fields.includes(key))) return null;
  return { ...current, ...edits };
}
