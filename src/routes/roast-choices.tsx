import { Button } from "@/components/ui/button";
import type { LibraryBag } from "@/lib/bags";
import type { matchCoffee } from "@/lib/coffee-match";

interface RoastChoicesProps {
  matches: ReturnType<typeof matchCoffee>;
  reuseFailed: boolean;
  disabled: boolean;
  onReuse: (bag: LibraryBag) => void;
  onNew: (bag: LibraryBag) => void;
}

const titles = {
  existing: "This roast already exists",
  different: "Different date? Choose New roast",
  unknown: "Which roast do you have?",
  suggestions: "Similar coffees",
};
const action = "h-11 flex-1 rounded-lg px-2 font-sans text-sm tracking-normal";

export function RoastChoices({
  matches,
  reuseFailed,
  disabled,
  onReuse,
  onNew,
}: RoastChoicesProps) {
  if (!matches.bags.length) return null;
  return (
    <section className="col-span-2 rounded-xl border border-border bg-panel px-3 py-2 text-sm">
      <details>
        <summary className="cursor-pointer pb-3 pt-1.5 font-semibold text-muted-foreground">
          About shared edits
        </summary>
        <p className="pb-2">
          Changing the roaster, coffee name, roast date, roast level or canonical coffee in
          Visualizer can update every linked Shot in the background. Changes may appear later. You
          can cancel here without saving.
        </p>
      </details>
      {matches.kind !== "new" ? (
        <>
          <h2 className="font-semibold text-highlight">{titles[matches.kind]}</h2>
          <p className="mt-1 text-muted-foreground">
            {matches.bags.every((bag) => bag.archived)
              ? "Archived roasts can’t be reused. Start a new roast or revise the details."
              : "Reuse keeps the saved details and discards this draft."}
          </p>
          {reuseFailed && (
            <p role="alert" className="mt-2 text-status-warning-foreground">
              Switch unconfirmed. Check the active bag before trying again.
            </p>
          )}
          <ul>
            {matches.bags.map((bag) => (
              <li key={bag.id} className="mt-2 break-words border-t border-border pt-2">
                <p className="font-semibold">
                  {bag.name} · {bag.roastDate ?? "No roast date"}
                </p>
                <p className="text-muted-foreground">
                  {bag.roaster}
                  {bag.archived && " · Archived"}
                </p>
                <div className="mt-2 flex gap-2">
                  {!bag.archived && (
                    <Button
                      type="button"
                      className={action}
                      disabled={disabled}
                      onClick={() => onReuse(bag)}
                    >
                      Reuse roast
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    className={action}
                    disabled={disabled}
                    onClick={() => onNew(bag)}
                  >
                    New roast
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p>This roast gets a separate history. Check the details below before saving.</p>
      )}
    </section>
  );
}
