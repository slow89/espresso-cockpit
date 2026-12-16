import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, Check, Plus, Smartphone } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { bagBookmark } from "@/lib/bag-link";
import { orderBags, type BagLibrary, type LibraryBag } from "@/lib/bags";
import { isShotActiveMachinePhase } from "@/lib/telemetry";
import { useActivateBag, useBagLibrary } from "@/rest/bags";
import { createBridgeClient } from "@/rest/client";
import { useMachineStateQuery } from "@/rest/queries";
import { ManualBagForm } from "./manual-bag-form";

interface PhoneLinkProps {
  origin: string;
  simulated: boolean;
}
function PhoneLink({ origin, simulated }: PhoneLinkProps) {
  const info = useQuery({
    queryKey: ["bridge", origin, "phone-address"],
    queryFn: () => createBridgeClient(origin).getInfo(),
    enabled: !simulated,
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: true,
  });
  const bookmark = simulated
    ? new URL("/?bags=true", window.location.origin).href
    : bagBookmark(info.isError ? undefined : info.data?.localIp);
  return (
    <aside className="hidden rounded-2xl border border-border bg-panel p-5 text-center md:block">
      <h2 className="flex items-center justify-center gap-2 font-semibold">
        <Smartphone aria-hidden className="size-4 text-primary" />
        Open on phone
      </h2>
      {bookmark ? (
        <>
          <QRCodeSVG
            role="img"
            aria-label="Coffee bags QR code"
            className="mx-auto my-4 rounded-lg"
            value={bookmark}
            marginSize={4}
            size={176}
          />
          <p className="text-sm leading-5 text-muted-foreground">
            Scan on the same Wi-Fi. Bookmark the page for next time.
          </p>
        </>
      ) : (
        <p className="mt-4 text-sm text-muted-foreground">
          {info.isLoading ? "Checking Wi-Fi…" : "Bridge has no local Wi-Fi address to share."}
        </p>
      )}
    </aside>
  );
}

type Library = Extract<BagLibrary, { status: "ready" }>;

interface BagListProps {
  library: Library;
  onNewRoast: (bag: LibraryBag) => void;
  origin: string;
}
function BagList({ library, origin, onNewRoast }: BagListProps) {
  const { machine, account, revision, activeId } = library;
  const { data: snapshot } = useMachineStateQuery();
  const extracting = library.extracting || isShotActiveMachinePhase(snapshot?.state);
  const activation = useActivateBag(origin);
  const { recent, older } = orderBags(library);
  const active = library.bags.find((bag) => bag.id === activeId);
  function row(bag: Library["bags"][number]) {
    const selected = bag.id === activeId;
    return (
      <li
        key={bag.id}
        className="flex min-h-[74px] items-center justify-between gap-2 border-b border-border py-2 md:min-h-[60px] md:py-1"
      >
        {bag.imageExpires && (
          <img
            className="size-14 shrink-0 rounded-lg object-cover md:size-12"
            alt={bag.name + " label"}
            src={origin + "/__control/bag-images/" + bag.id + "?expires=" + bag.imageExpires}
          />
        )}
        <div className="min-w-0 flex-1">
          <h3 className="break-words font-semibold">{bag.name}</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {bag.roaster} · {bag.roastDate ?? "No roast date"}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-center">
          {selected ? (
            <span className="flex shrink-0 items-center gap-1 px-3 text-sm font-semibold text-status-success-foreground">
              <Check aria-hidden className="size-4" /> Active
            </span>
          ) : (
            <Button
              size="sm"
              variant="outline"
              className="h-11 shrink-0 rounded-lg border-primary/30 px-3 font-sans text-sm tracking-normal text-primary"
              disabled={extracting || !snapshot || activation.isPending}
              onClick={() => activation.mutate({ machine, account, revision, bagId: bag.id })}
            >
              {activation.isPending && activation.variables.bagId === bag.id
                ? "Confirming…"
                : "Make active"}
            </Button>
          )}
          <button
            type="button"
            disabled={activation.isPending}
            className="min-h-11 px-3 text-sm font-semibold text-highlight md:hidden"
            onClick={() => onNewRoast(bag)}
          >
            New roast
          </button>
        </div>
      </li>
    );
  }
  return (
    <>
      <div role="status" className="mb-4 rounded-xl border border-border bg-panel px-4 py-3">
        <p className="text-base font-semibold">
          {active
            ? `${active.name} is active`
            : activeId
              ? "Active bag unavailable"
              : "No active bag"}
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          {extracting
            ? "Switching is locked during extraction."
            : active
              ? "Bridge confirmed this bag. You can close this page."
              : "You can brew without a bag."}
        </p>
      </div>
      {activation.isError && (
        <p role="alert" className="mb-3 text-sm text-status-warning-foreground">
          Switch unconfirmed. Check the active bag before trying again.
        </p>
      )}
      {recent.length > 0 && (
        <>
          <h2 className="text-sm font-semibold text-highlight">Recently used</h2>
          <ul>{recent.map(row)}</ul>
        </>
      )}
      {older.length > 0 && (
        <details open={!recent.length} className="mt-2">
          <summary className="cursor-pointer py-3 text-sm font-semibold text-highlight">
            {recent.length ? "More bags" : "Saved bags"} ({older.length})
          </summary>
          <ul>{older.map(row)}</ul>
        </details>
      )}
      {!recent.length && !older.length && <p>No saved bags in Visualizer.</p>}
    </>
  );
}

export function BagsPage() {
  const { data, origin, simulated, loading, refresh } = useBagLibrary();
  const [draft, setDraft] = useState<{
    origin: string;
    machine: string;
    account: string;
    source?: LibraryBag;
  } | null>(null);
  const ready = data?.status === "ready" ? data : undefined;
  if (
    draft &&
    (origin !== draft.origin ||
      (ready && (draft.machine !== ready.machine || draft.account !== ready.account)))
  ) {
    setDraft(null);
    return null;
  }
  if (draft)
    return (
      <ManualBagForm
        origin={origin}
        library={ready}
        source={draft.source}
        onClose={() => {
          setDraft(null);
          void refresh();
        }}
      />
    );
  return (
    <section className="mx-auto max-w-5xl px-4 py-4 md:px-8 md:py-3">
      <header className="mb-5 flex items-center gap-4 md:mb-3">
        <Button asChild variant="outline" size="icon" className="rounded-xl">
          <Link to="/" aria-label="Back to Brew">
            <ArrowLeft className="size-5" />
          </Link>
        </Button>
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-highlight">
            Visualizer
          </p>
          <h1 className="text-2xl font-semibold">Coffee bags</h1>
        </div>
        {ready && simulated && (
          <Button
            className="ml-auto h-11 rounded-xl px-3 font-sans text-sm tracking-normal md:hidden"
            onClick={() => setDraft({ origin, machine: ready.machine, account: ready.account })}
          >
            <Plus aria-hidden className="size-4" /> Add bag
          </Button>
        )}
      </header>
      <div className="grid items-start gap-8 md:grid-cols-[minmax(0,1fr)_260px]">
        <div>
          {data?.status === "ready" ? (
            <BagList
              key={JSON.stringify([origin, data.machine, data.account])}
              library={data}
              onNewRoast={(source) =>
                setDraft({ origin, machine: data.machine, account: data.account, source })
              }
              origin={origin}
            />
          ) : loading ? (
            <p role="status">Checking shared bags…</p>
          ) : (
            <div role="status" className="rounded-2xl border border-border bg-panel p-5">
              <h2 className="font-semibold">
                {data?.status === "access"
                  ? "Visualizer access unavailable"
                  : "Shared bags unavailable"}
              </h2>
              <p className="mt-2 text-muted-foreground">
                {!simulated
                  ? "This Bridge needs support for personal Visualizer bags and shared selection."
                  : data?.status === "access"
                    ? "Check Coffee Management and access to your personal bags."
                    : "Check the Bridge connection and shared storage."}{" "}
                You can still brew without a bag.
              </p>
              {simulated && (
                <Button variant="outline" className="mt-4" onClick={() => void refresh()}>
                  Try again
                </Button>
              )}
            </div>
          )}
        </div>
        <PhoneLink origin={origin} simulated={simulated} />
      </div>
    </section>
  );
}
