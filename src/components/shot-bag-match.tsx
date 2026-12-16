import { useState } from "react";
import { ChevronDown, Pencil, X } from "lucide-react";
import { ModalDialog } from "@/components/ui/modal-dialog";
import { orderBags, type BagLibrary, type LibraryBag } from "@/lib/bags";
import type { ShotBagView } from "@/lib/shot-bags";
import { useChangeShotBag } from "@/rest/shot-bags";

const messages = {
  pending: "Pending · Waiting for upload ID",
  syncing: "Pending sync",
  linked: "Linked in Visualizer",
  unassigned: "No bag linked",
  review: "Bag conflict · Review in Visualizer",
  access: "Check Visualizer write access",
  unconfirmed: "Not confirmed · Check Visualizer",
};

interface Props {
  view: ShotBagView;
  library: Extract<BagLibrary, { status: "ready" }>;
  origin: string;
}

const editorId = import.meta.env.DEV ? crypto.randomUUID?.() : undefined;

export function ShotBagMatch({ view, library, origin }: Props) {
  const [pickerVersion, setPickerVersion] = useState<string | null>(null);
  const mutation = useChangeShotBag(origin);
  const selected =
    mutation.isPending && mutation.variables.action === "assign"
      ? mutation.variables.bagId
      : view.bagId;
  const bag =
    library.bags.find((b) => b.id === selected) ??
    (view.name ? { name: view.name, roastDate: null } : undefined);
  const undoId = !mutation.isPending && view.undoId === editorId ? view.undoId : undefined;
  const stale = pickerVersion !== null && pickerVersion !== view.version;
  const { recent, older } = orderBags(library);

  function option(choice: LibraryBag) {
    return (
      <button
        type="button"
        key={choice.id}
        className="flex min-h-16 w-full items-center gap-3 border-b border-border/60 px-1 py-2 text-left hover:bg-panel-strong"
        disabled={stale || mutation.isPending}
        onClick={() => {
          if (!pickerVersion || !editorId) return;
          setPickerVersion(null);
          mutation.mutate({
            action: "assign",
            extractionId: view.extractionId,
            version: pickerVersion,
            editId: editorId,
            bagId: choice.id,
          });
        }}
      >
        {choice.imageExpires && (
          <img
            className="size-12 rounded-lg object-cover"
            alt={choice.name + " label"}
            src={origin + "/__control/bag-images/" + choice.id + "?expires=" + choice.imageExpires}
          />
        )}
        <span className="min-w-0 flex-1">
          <span className="block break-words font-semibold">{choice.name}</span>
          <span className="text-sm text-muted-foreground">
            {choice.roaster} · {choice.roastDate ?? "Undated"}
          </span>
        </span>
        {choice.id === library.activeId && (
          <span className="text-xs text-status-success-foreground">Active</span>
        )}
      </button>
    );
  }

  return (
    <div className="px-3 pb-2 md:px-4">
      <div className="flex items-center gap-1">
        <button
          type="button"
          disabled={mutation.isPending}
          aria-haspopup="dialog"
          id={"name-" + view.extractionId}
          aria-label={
            bag
              ? "Change shot bag · " + bag.name + " · " + (bag.roastDate ?? "Undated")
              : "Assign bag"
          }
          className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left text-sm font-medium text-highlight"
          onClick={() => setPickerVersion(view.version)}
        >
          <span className="break-words">
            {bag ? (
              <>
                <span className="sr-only">Brew bag · </span>
                {bag.name}{" "}
                <span className="block text-xs text-muted-foreground">
                  {bag.roastDate ?? "Undated"}
                </span>
              </>
            ) : (
              "Assign bag"
            )}
          </span>
          <Pencil className="size-3.5 shrink-0" aria-hidden />
        </button>
        {undoId && (
          <button
            className="min-h-11 px-2 text-sm font-semibold text-highlight"
            type="button"
            onClick={() =>
              mutation.mutate({
                action: "undo",
                extractionId: view.extractionId,
                version: view.version,
                editId: undoId,
              })
            }
          >
            Undo
          </button>
        )}
      </div>
      <p
        id={"bag-" + view.extractionId}
        role="status"
        className={
          view.status === "linked" && !mutation.isError
            ? "text-xs text-status-success-foreground"
            : "text-xs text-status-warning-foreground"
        }
      >
        {mutation.isPending
          ? "Pending · Verifying…"
          : mutation.isError && !["access", "unconfirmed"].includes(view.status)
            ? "Change not confirmed · Check current bag"
            : view.status === "pending" && !view.shotId
              ? "Pending · Waiting for shot"
              : messages[view.status]}
      </p>
      {pickerVersion && (
        <ModalDialog
          className="my-auto max-h-[90dvh] overflow-y-auto rounded-xl"
          label="Bag for this shot"
          onClose={() => setPickerVersion(null)}
        >
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">Bag for this shot</h2>
            <button
              className="grid size-11 place-items-center"
              aria-label="Close"
              type="button"
              onClick={() => setPickerVersion(null)}
            >
              <X className="size-5" />
            </button>
          </div>
          <p className="mb-3 text-sm text-muted-foreground">The next brew stays the same.</p>
          {stale ? (
            <p role="alert">This shot changed. Close and reopen to see the current bag.</p>
          ) : (
            <>
              {recent.map(option)}
              {older.length > 0 && (
                <details open={!recent.length}>
                  <summary className="flex min-h-12 cursor-pointer items-center gap-1 font-medium text-highlight">
                    All bags <ChevronDown className="size-4" />
                  </summary>
                  {older.map(option)}
                </details>
              )}
              {!recent.length && !older.length && <p>No saved bags available.</p>}
            </>
          )}
        </ModalDialog>
      )}
    </div>
  );
}
