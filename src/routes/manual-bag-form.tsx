import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { BagLibrary } from "@/lib/bags";
import { manualBagSchema, type SavedBag } from "@/lib/manual-bag";
import { isShotActiveMachinePhase } from "@/lib/telemetry";
import { readSavedBag, saveManualBag, useActivateBag } from "@/rest/bags";
import { useMachineStateQuery } from "@/rest/queries";

interface ManualBagFormProps {
  origin: string;
  library?: Extract<BagLibrary, { status: "ready" }>;
  onClose: () => void;
}

const extraFields = [
  ["region", "Region"],
  ["farm", "Farm"],
  ["farmer", "Producer"],
  ["elevation", "Elevation"],
  ["harvest_time", "Harvest time"],
  ["quality_score", "Quality score"],
  ["place_of_purchase", "Place of purchase"],
  ["url", "Product page"],
];
const fieldClass = "mt-1 min-w-0 rounded-lg bg-panel font-sans text-base tracking-normal";
const labelClass = "min-w-0 text-sm font-medium";
const actionClass = "rounded-xl px-4 font-sans text-base tracking-normal";

function field(name: string, label: string, required = false) {
  return (
    <label key={name} className={labelClass}>
      {label}
      {required && (
        <span aria-hidden className="text-highlight">
          {" "}
          *
        </span>
      )}
      <Input
        name={name}
        className={fieldClass}
        required={required}
        pattern={required ? ".*\\S.*" : undefined}
      />
    </label>
  );
}

const errors = {
  duplicate: "This roast already exists. Check your saved bags or change the date.",
  unsupported: "Check your details. The available fields may have changed.",
  unavailable: "Bridge changed. Check your connection and try again.",
  failed: "Roaster saved. The bag could not be saved. Try again.",
};

export function ManualBagForm({ origin, library, onClose }: ManualBagFormProps) {
  const { data: snapshot } = useMachineStateQuery();
  const activate = useActivateBag(origin);
  const [saved, setSaved] = useState<(SavedBag & { name: string; roaster: string }) | null>(null);

  const [roastDate, setRoastDate] = useState("");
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
    isPending: busy,
    isError,
    data: warning,
  } = useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: submit,
  });
  const error = isError
    ? saved
      ? "Check the Bridge connection and retry activation."
      : "Save unconfirmed. Check Visualizer and try again."
    : warning;
  const disabled = busy || Boolean(locked) || (!saved && unsupported.length > 0);

  async function submit(form?: FormData) {
    if (!library) return;
    let record = saved;
    if (!record && form) {
      const { roaster, ...coffee } = Object.fromEntries(
        [...form].filter(([, value]) => String(value).trim()),
      );
      const { machine, account, revision } = library;
      const draft = manualBagSchema.safeParse({
        machine,
        account,
        revision,
        roaster,
        coffee: {
          ...coffee,
          metadata: Object.fromEntries(
            Object.entries(metadata).filter(([, value]) => value.trim()),
          ),
        },
      });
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
          <fieldset disabled={busy} className="grid min-w-0 grid-cols-2 gap-x-3 gap-y-3">
            {field("roaster", "Roaster", true)}
            {field("name", "Coffee name", true)}
            {field("variety", "Varietal")}
            {field("country", "Origin (country)")}
            {field("processing", "Processing")}
            {field("roast_level", "Roast level")}
            <label className={labelClass}>
              Roast date
              <Input
                name="roast_date"
                type="date"
                value={roastDate}
                onChange={(event) => setRoastDate(event.target.value)}
                className={fieldClass}
              />
            </label>
            {!roastDate && (
              <p className="self-end pb-1 text-sm leading-5 text-status-warning-foreground">
                No roast date. You can save it undated.
              </p>
            )}
            {[
              ["tasting_notes", "Printed tasting notes"],
              ["notes", "Personal notes"],
            ].map(([name, label]) => (
              <label key={name} className={labelClass + " col-span-2"}>
                {label}
                <textarea
                  name={name}
                  rows={2}
                  className={
                    fieldClass +
                    " block w-full resize-y border border-border px-3 py-2 focus-visible:outline-ring"
                  }
                />
              </label>
            ))}
            <details className="col-span-2 border-y border-border">
              <summary className="cursor-pointer py-3 text-sm font-semibold text-highlight">
                More details
              </summary>
              <div className="grid grid-cols-2 gap-3 pb-4">
                {extraFields.map(([name, label]) => field(name, label))}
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
          disabled={disabled}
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
