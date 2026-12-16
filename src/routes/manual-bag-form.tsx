import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { labelFields, mergeLabel, type LabelDraft, type LabelField } from "@/lib/bag-label";
import type { BagLibrary, LibraryBag } from "@/lib/bags";
import { matchCoffee, newRoast } from "@/lib/coffee-match";
import { parseBagForm, type SavedBag } from "@/lib/manual-bag";
import { isShotActiveMachinePhase } from "@/lib/telemetry";
import { readSavedBag, saveManualBag, useActivateBag } from "@/rest/bags";
import { useMachineStateQuery } from "@/rest/queries";
import { LabelPhotos } from "./label-photos";
import { RoastChoices } from "./roast-choices";

interface ManualBagFormProps {
  origin: string;
  library?: Extract<BagLibrary, { status: "ready" }>;
  source?: LibraryBag;
  onClose: () => void;
}

const extraFields = [
  "region",
  "farm",
  "farmer",
  "elevation",
  "harvest_time",
  "quality_score",
  "url",
] as const;
const fieldClass = "mt-1 min-w-0 rounded-lg bg-panel font-sans text-base tracking-normal";
const notesClass =
  fieldClass + " block w-full resize-y border border-border px-3 py-2 focus-visible:outline-ring";
const labelClass = "min-w-0 text-sm font-medium";
const actionClass = "rounded-xl px-4 font-sans text-base tracking-normal";

const errors = {
  duplicate: "This roast already exists. Check your saved bags or change the date.",
  unsupported: "Check your details. The available fields may have changed.",
  unavailable: "Bridge changed. Check your connection and try again.",
  failed: "Roaster saved. The bag could not be saved. Try again.",
};

export function ManualBagForm({ origin, library, source, onClose }: ManualBagFormProps) {
  const { data: snapshot } = useMachineStateQuery();
  const activate = useActivateBag(origin);
  const [saved, setSaved] = useState<(SavedBag & { name: string; roaster: string }) | null>(null);

  const [reading, setReading] = useState(false);
  const [draft, setDraft] = useState<LabelDraft>(() =>
    source ? newRoast(source) : { values: {}, review: {} },
  );
  const [sourceId, setSourceId] = useState(source?.id);
  const matches = matchCoffee(draft.values, library?.bags ?? [], sourceId);
  const creatingRoast = Boolean(sourceId);
  const chooseRoast = matches.kind !== "suggestions" && matches.kind !== "new";
  const roastDate = draft.values.roast_date;

  function field(key: LabelField, required = false) {
    const hint = draft.review[key];
    const props = {
      name: key,
      value: draft.values[key] ?? "",
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        const value = event.target.value;
        setDraft((current) => ({
          values: { ...current.values, [key]: value },
          review: { ...current.review, [key]: undefined },
        }));
      },
    };
    return (
      <label key={key} className={labelClass + (key === "tasting_notes" ? " col-span-2" : "")}>
        {labelFields[key]}
        {required && (
          <span aria-hidden className="text-highlight">
            {" "}
            *
          </span>
        )}
        {key === "tasting_notes" ? (
          <textarea {...props} rows={2} className={notesClass} />
        ) : (
          <Input
            {...props}
            type={key === "roast_date" ? "date" : "text"}
            className={fieldClass}
            required={required}
            pattern={required ? ".*\\S.*" : undefined}
          />
        )}
        {hint && (
          <span className="mt-1 block break-words text-sm text-status-warning-foreground">
            {hint}
          </span>
        )}
      </label>
    );
  }

  const [metadata, setMetadata] = useState<Record<string, string>>({});
  const unsupported = Object.entries(metadata).filter(
    ([key, value]) => library && !library.customFields.includes(key) && value.trim(),
  );
  const locked =
    !library || !snapshot
      ? "Reconnect to Bridge and Visualizer to continue. You can still brew."
      : library.extracting || isShotActiveMachinePhase(snapshot.state)
        ? "Wait for extraction to finish."
        : "";
  const {
    mutate,
    isPending: saving,
    isError,
    data: warning,
  } = useMutation({
    gcTime: 0,
    networkMode: "always",
    retry: false,
    mutationFn: submit,
  });
  const busy = saving || activate.isPending;
  const error = isError
    ? saved
      ? "Check the Bridge connection and retry activation."
      : "Save unconfirmed. Check Visualizer and try again."
    : warning;
  const disabled = busy || reading || Boolean(locked) || (!saved && unsupported.length > 0);

  function reuse(bag: LibraryBag) {
    if (!library) return;
    const { machine, account, revision } = library;
    activate.mutate({ machine, account, revision, bagId: bag.id }, { onSuccess: onClose });
  }

  async function submit(form?: FormData) {
    if (!library) return;
    let record = saved;
    if (!record && form) {
      const draft = parseBagForm(form, metadata, library);
      if (!draft.success) return errors.unsupported;
      const result = await saveManualBag(origin, draft.data);
      if (result.status !== "saved") return errors[result.status];
      record = { ...result, name: draft.data.coffee.name, roaster: draft.data.roaster };
      setSaved(record);
    }
    if (!record) return;
    const current = await readSavedBag(origin, record, library);
    if (current.activeId !== record.bagId) {
      if (current.choiceVersion !== record.choiceVersion)
        return "A newer bag was selected. Return to your bags to review it.";
      if (current.extracting || (form && current.revision !== library.revision))
        return "Bridge changed. Check the selection before retrying.";
      const { machine, account, revision } = current;
      await activate.mutateAsync({ machine, account, revision, bagId: record.bagId });
    }
    onClose();
  }

  return (
    <section className="mx-auto max-w-lg px-4 py-4">
      <header className="mb-4">
        <p className="text-xs font-semibold uppercase tracking-widest text-highlight">Visualizer</p>
        <h1 className="text-2xl font-semibold">
          {saved
            ? busy
              ? "Confirming activation…"
              : "Saved, awaiting activation"
            : creatingRoast
              ? "New roast"
              : "New coffee bag"}
        </h1>
      </header>
      {saved && (
        <div className="break-words rounded-xl border border-border bg-panel px-4 py-3">
          <h2 className="font-semibold">{saved.name}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {saved.roaster} · {roastDate || "No roast date"}
          </p>
        </div>
      )}
      {!saved && (
        <form id="manual-bag" onSubmit={(event) => event.preventDefault()}>
          <fieldset disabled={busy || reading} className="min-w-0">
            <LabelPhotos
              origin={origin}
              onBusy={setReading}
              onRead={(reading) => setDraft((current) => mergeLabel(current, reading))}
            />
          </fieldset>
          <fieldset disabled={busy} className="grid min-w-0 grid-cols-2 gap-x-3 gap-y-3">
            {field("roaster", true)}
            {field("name", true)}
            <div className="col-span-2 grid grid-cols-2 gap-3">
              {field("roast_date", creatingRoast)}
              {!roastDate && !chooseRoast && (
                <p className="self-end pb-1 text-sm leading-5 text-status-warning-foreground">
                  {creatingRoast
                    ? "Enter the new roast date."
                    : "No roast date. You can save it undated."}
                </p>
              )}
            </div>
            <RoastChoices
              matches={matches}
              reuseFailed={activate.isError}
              disabled={busy || reading || Boolean(locked)}
              onReuse={reuse}
              onNew={(bag) => {
                activate.reset();
                setDraft(newRoast(bag, draft));
                setSourceId(bag.id);
              }}
            />
            {field("variety")}
            {field("country")}
            {field("processing")}
            {field("roast_level")}
            {field("tasting_notes")}
            <label className={labelClass + " col-span-2"}>
              Personal notes
              <textarea key={sourceId} name="notes" rows={2} className={notesClass} />
            </label>
            <details className="col-span-2 border-y border-border">
              <summary className="cursor-pointer py-3 text-sm font-semibold text-highlight">
                More details{extraFields.some((key) => draft.review[key]) && " · Check readings"}
              </summary>
              <div className="grid grid-cols-2 gap-3 pb-4">
                {extraFields.map((key) => field(key))}
                <label className={labelClass}>
                  Place of purchase
                  <Input name="place_of_purchase" className={fieldClass} />
                </label>
                {library?.customFields.map((key) => (
                  <label className={labelClass} key={key}>
                    {key}
                    <Input
                      className={fieldClass}
                      value={metadata[key] ?? ""}
                      onChange={(event) => setMetadata({ ...metadata, [key]: event.target.value })}
                    />
                  </label>
                ))}
              </div>
            </details>
          </fieldset>
        </form>
      )}
      {!saved && unsupported.length > 0 && (
        <div role="alert" className="mt-3 text-sm text-status-warning-foreground">
          <p>Visualizer no longer supports these fields. Copy any details you want to keep.</p>
          {unsupported.map(([key, value]) => (
            <p key={key} className="break-words">
              {key} · {value}
            </p>
          ))}
          <Button
            variant="outline"
            className="mt-2"
            onClick={() =>
              setMetadata(
                Object.fromEntries(
                  Object.entries(metadata).filter(([key]) => library?.customFields.includes(key)),
                ),
              )
            }
          >
            Discard unsupported fields
          </Button>
        </div>
      )}
      {(locked || error) && (
        <p role="alert" className="mt-3 text-sm text-status-warning-foreground">
          {locked || error}
        </p>
      )}
      <div className="mt-4 flex gap-3">
        <Button variant="outline" className={actionClass} disabled={busy} onClick={onClose}>
          {saved ? "My bags" : "Cancel"}
        </Button>
        <Button
          className={actionClass + " flex-1"}
          form={saved ? undefined : "manual-bag"}
          type="button"
          disabled={disabled || (!saved && (chooseRoast || (creatingRoast && !roastDate)))}
          onClick={(event) => {
            const form = event.currentTarget.form;
            if (!form || form.reportValidity()) mutate(form ? new FormData(form) : undefined);
          }}
        >
          {busy
            ? saved
              ? "Confirming…"
              : "Saving…"
            : saved
              ? "Retry activation"
              : "Save & activate"}
        </Button>
      </div>
    </section>
  );
}
