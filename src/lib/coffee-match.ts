import type { LabelDraft } from "./bag-label";
import type { LibraryBag } from "./bags";

export function coffeeKey(value = "") {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

function similar(a: string, b: string) {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 3) return false;
  if (a.includes(b) || b.includes(a)) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : b.slice(i + 1) === a.slice(i);
}

export function matchCoffee(values: LabelDraft["values"], bags: LibraryBag[], sourceId?: string) {
  const name = coffeeKey(values.name);
  const roaster = coffeeKey(values.roaster);
  const same = bags.filter(
    (bag) => name && roaster && coffeeKey(bag.name) === name && coffeeKey(bag.roaster) === roaster,
  );
  if (same.length) {
    const dated = same.filter((bag) => values.roast_date && bag.roastDate === values.roast_date);
    if (dated.length) return { kind: "existing", bags: dated } as const;
    if (same.some((bag) => bag.id === sourceId)) return { kind: "new", bags: same } as const;
    return { kind: values.roast_date ? "different" : "unknown", bags: same } as const;
  }
  const suggestions = bags.filter(
    (bag) =>
      name &&
      similar(name, coffeeKey(bag.name)) &&
      (!roaster || similar(roaster, coffeeKey(bag.roaster)) || name === coffeeKey(bag.name)),
  );
  return { kind: "suggestions", bags: suggestions } as const;
}

export function newRoast(bag: LibraryBag, draft?: LabelDraft): LabelDraft {
  const values = { ...bag.details, ...draft?.values, roaster: bag.roaster, name: bag.name };
  if (!values.roast_date || values.roast_date === bag.roastDate) delete values.roast_date;
  return {
    values,
    review: {
      ...draft?.review,
      roaster: undefined,
      name: undefined,
      roast_date: values.roast_date ? draft?.review.roast_date : undefined,
    },
  };
}
