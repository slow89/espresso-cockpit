import { z } from "zod";

export const labelFields = {
  roaster: "Roaster",
  name: "Coffee name",
  variety: "Varietal",
  country: "Origin (country)",
  processing: "Processing",
  roast_level: "Roast level",
  roast_date: "Roast date",
  tasting_notes: "Printed tasting notes",
  region: "Region",
  farm: "Farm",
  farmer: "Producer",
  elevation: "Elevation",
  harvest_time: "Harvest time",
  quality_score: "Quality score",
  url: "Product page",
} as const;

export type LabelField = keyof typeof labelFields;
type Readings = Partial<Record<LabelField, string>>;
export type Reading = { values: Readings; uncertain: LabelField[] };
export type LabelDraft = { values: Readings; review: Readings };

const rawLabel = z
  .object({
    uncertain: z.array(z.string()).default([]),
    date: z.object({ kind: z.string(), value: z.string() }).nullish(),
  })
  .catchall(z.unknown());

export function readLabel(input: unknown): Reading {
  const { date, uncertain, ...text } = rawLabel.parse(input);
  const values: Readings = {};
  for (const key of Object.keys(labelFields) as LabelField[]) {
    const value = text[key];
    if (key !== "roast_date" && typeof value === "string" && value.trim())
      values[key] = value.trim();
  }
  if (date?.kind === "roasted_on" && z.iso.date().safeParse(date.value).success)
    values.roast_date = date.value;
  if (!Object.keys(values).length) throw new Error("No label details");
  return {
    values,
    uncertain: (Object.keys(values) as LabelField[]).filter((key) => uncertain.includes(key)),
  };
}

export function mergeLabel(draft: LabelDraft, reading: Reading): LabelDraft {
  const values = { ...draft.values };
  const review = { ...draft.review };
  for (const key of Object.keys(reading.values) as LabelField[]) {
    const value = reading.values[key];
    if (!(key in values)) {
      values[key] = value;
      if (reading.uncertain.includes(key)) review[key] = "Uncertain reading. Please check.";
    } else if (values[key] !== value) review[key] = "Also read “" + value + "”. Kept your entry.";
  }
  return { values, review };
}

export async function preparePhoto(file: File) {
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    file.size > 16 * 1024 * 1024
  )
    throw new Error("Unsupported photo");
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("No canvas");
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.85);
  } finally {
    bitmap.close();
  }
}
