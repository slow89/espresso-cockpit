import { expect, it } from "vitest";
import { matchCoffee, newRoast } from "./coffee-match";

const coffee = { roaster: "High Road", name: "Vista" };
const undated = { ...coffee, id: "first", roastDate: null };
const dated = {
  ...coffee,
  id: "second",
  roastDate: "2026-11-04",
  details: { variety: "Bourbon", region: "Cauca", tasting_notes: "Berry" },
};

it("keeps an undated prior bag as a choice, never a known-date match", () => {
  const bags = [undated, dated];
  expect(matchCoffee(coffee, bags)).toEqual({ kind: "unknown", bags });
  expect(matchCoffee({ ...coffee, roast_date: dated.roastDate }, bags)).toEqual({
    kind: "existing",
    bags: [dated],
  });
  expect(matchCoffee({ ...coffee, roast_date: "2026-12-01" }, bags).kind).toBe("different");
});

it("keeps deliberate clears and asks for a fresh date even when starting on a matching label", () => {
  const draft = newRoast(dated, {
    values: { ...coffee, roast_date: dated.roastDate, region: "" },
    review: {},
  });
  expect(draft.values).toEqual({
    ...coffee,
    variety: "Bourbon",
    region: "",
    tasting_notes: "Berry",
  });
  expect(matchCoffee(draft.values, [dated], dated.id).kind).toBe("new");
  expect(
    matchCoffee({ ...draft.values, roast_date: dated.roastDate }, [dated], dated.id).kind,
  ).toBe("existing");
});
