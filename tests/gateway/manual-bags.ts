import { coffeeKey } from "../../src/lib/coffee-match";
import { mergeBagMetadata, type ManualBag } from "../../src/lib/manual-bag";

type PersonalBag = Omit<ManualBag["coffee"], "roast_date" | "metadata"> & {
  archived?: boolean;
  id: string;
  roaster: string;
  roaster_id: string;
  roast_date: string | null;
  metadata: Record<string, unknown> | null;
  image?: string;
};

export class PersonalLibrary {
  readonly roasters: { id: string; name: string }[] = [];
  readonly bags: PersonalBag[] = [];
  fields = ["Lot"];
  failNextBag = false;

  constructor(seed: Omit<PersonalBag, "roaster_id">[]) {
    for (const bag of seed) {
      const roaster = this.resolveRoaster(bag.roaster);
      this.bags.push({ ...bag, roaster_id: roaster.id });
    }
  }

  private resolveRoaster(name: string) {
    const existing = this.roasters.find((r) => coffeeKey(r.name) === coffeeKey(name));
    if (existing) return existing;
    const created = { id: crypto.randomUUID(), name };
    this.roasters.push(created);
    return created;
  }

  create(input: ManualBag, choiceVersion: number) {
    const { metadata, ...details } = input.coffee;
    const values = mergeBagMetadata({}, metadata ?? {}, this.fields);
    if (!values) return { status: "unsupported" } as const;
    const roaster = this.resolveRoaster(input.roaster);
    const roast_date = details.roast_date ?? null;
    if (
      this.bags.some(
        (bag) =>
          bag.roaster_id === roaster.id &&
          bag.roast_date === roast_date &&
          coffeeKey(bag.name) === coffeeKey(details.name),
      )
    )
      return { status: "duplicate" } as const;
    if (this.failNextBag) {
      this.failNextBag = false;
      return { status: "failed" } as const;
    }
    const coffee_bag = {
      ...details,
      roast_date,
      roaster_id: roaster.id,
      metadata: Object.keys(values).length ? values : null,
    };
    const id = crypto.randomUUID();
    this.bags.push({ ...coffee_bag, id, roaster: roaster.name });
    return { status: "saved", bagId: id, roasterId: roaster.id, choiceVersion } as const;
  }
}
