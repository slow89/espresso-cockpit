import { expect, it } from "vitest";
import { readLabel, mergeLabel } from "./bag-label";

it("accepts only a clearly identified roast date and never fills personal notes", () => {
  const label = { name: "Mistral", notes: "Bad", roast_date: "2027-05-01" };
  expect(readLabel(label).values).toEqual({ name: "Mistral" });
  for (const kind of ["best_before", "unknown", "use_by"]) {
    expect(readLabel({ ...label, date: { kind, value: "2027-05-01" } }).values).toEqual({
      name: "Mistral",
    });
  }
  expect(readLabel({ date: { kind: "roasted_on", value: "2026-11-04" } }).values).toEqual({
    roast_date: "2026-11-04",
  });
  expect(() => readLabel({ date: { kind: "roasted_on", value: "2026-02-30" } })).toThrow();
  expect(() => readLabel({ name: " ", country: null })).toThrow();
});

it("fills gaps and flags conflicts without replacing earlier readings or cleared edits", () => {
  const draft = mergeLabel(
    { values: { variety: "Pink Bourbon", processing: "" }, review: {} },
    { values: { variety: "Caturra", name: "Mistral", processing: "Washed" }, uncertain: [] },
  );
  expect(draft.values).toEqual({ variety: "Pink Bourbon", name: "Mistral", processing: "" });
  expect(draft.review).toEqual({
    variety: expect.stringContaining("Caturra"),
    processing: expect.stringContaining("Washed"),
  });
  expect(
    mergeLabel(draft, readLabel({ name: "Other", region: "Cauca", uncertain: ["region"] })),
  ).toMatchObject({
    values: { name: "Mistral", region: "Cauca" },
    review: {
      name: expect.stringContaining("Other"),
      variety: expect.stringContaining("Caturra"),
      region: expect.stringContaining("Uncertain"),
    },
  });
});
