import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { createBridgeClient } from "@/rest/client";
import { bridgeQueryKeys, getGatewayOrigin, useShotsQuery } from "@/rest/queries";
import type { ShotRecord } from "@/rest/types";
import { parseGrind } from "@/lib/grind";

function grindLabel(value?: string | null) {
  return parseGrind(value ?? "") ?? (value || "Unknown");
}

interface PostShotGrindProps {
  started?: string | null;
  shot?: ShotRecord | null;
}

export function PostShotGrind({ started, shot }: PostShotGrindProps) {
  const [editing, setEditing] = useState(false);
  const saved = shot?.workflow?.context?.grinderSetting;
  return (
    <div className="mt-2 font-mono text-xs">
      <div className="flex items-center justify-between gap-2">
        <span>Grind · {grindLabel(shot ? saved : started)}</span>
        {shot?.id ? (
          <Button
            size="sm"
            variant="secondary"
            className="h-10"
            aria-expanded={editing}
            onClick={() => setEditing(!editing)}
          >
            {editing ? "Close" : "Correct grind"}
          </Button>
        ) : (
          <span className="text-muted-foreground">Awaiting Bridge</span>
        )}
      </div>
      {shot && (saved ?? null) !== (started ?? null) ? (
        <p className="text-status-warning-foreground">At brew start · {grindLabel(started)}</p>
      ) : null}
      {editing && shot?.id ? <Correction key={shot.id} current={shot} /> : null}
    </div>
  );
}

interface CorrectionProps {
  current: ShotRecord;
}

function Correction({ current }: CorrectionProps) {
  const shots = useShotsQuery();
  const [selectedId, select] = useState(current.id);
  const [draft, setDraft] = useState<string>();
  const cache = useQueryClient();
  const origin = getGatewayOrigin();
  const correction = useMutation({
    networkMode: "always",
    mutationFn: ({ shot, setting }: { shot: ShotRecord; setting: string | null }) =>
      createBridgeClient(origin).correctShotGrind(shot, setting),
    onSuccess: (saved) => {
      cache.setQueryData(bridgeQueryKeys.shot(origin, saved.id!), saved);
      void cache.invalidateQueries({ queryKey: bridgeQueryKeys.shots(origin) });
      setDraft(undefined);
    },
  });
  const recent = [
    current,
    ...(shots.data?.items ?? []).filter(
      (item) =>
        item.id &&
        item.timestamp &&
        item.id !== current.id &&
        Date.parse(item.timestamp) < Date.parse(current.timestamp!),
    ),
  ];
  const selected = recent.find((item) => item.id === selectedId);
  const existing = selected?.workflow?.context?.grinderSetting ?? null;
  const value = draft ?? parseGrind(existing ?? "") ?? existing ?? "";
  const setting = parseGrind(value);
  return (
    <div className="mt-1 space-y-2">
      <select
        aria-label="Shot to correct"
        className="h-10 w-full rounded border border-border bg-panel px-2"
        value={selectedId ?? ""}
        disabled={correction.isPending}
        onChange={(event) => {
          select(event.target.value);
          setDraft(undefined);
          correction.reset();
        }}
      >
        {recent.map((item, index) => (
          <option key={item.id} value={item.id!}>
            {index === 0
              ? "This shot"
              : index === 1
                ? "Previous shot"
                : new Date(item.timestamp!).toLocaleDateString()}{" "}
            · {new Date(item.timestamp!).toLocaleTimeString()} ·{" "}
            {grindLabel(item.workflow?.context?.grinderSetting)}
          </option>
        ))}
      </select>
      <div className="flex gap-2">
        <input
          aria-label="Corrected grind"
          inputMode="decimal"
          placeholder="Unknown"
          value={value}
          disabled={correction.isPending || !selected}
          onFocus={(event) => event.target.select()}
          onChange={(event) => {
            setDraft(event.target.value);
            correction.reset();
          }}
          className="h-10 min-w-0 flex-1 rounded border border-border bg-panel-strong px-2 text-center text-base"
        />
        <Button
          className="h-10"
          disabled={
            correction.isPending || !selected || setting === undefined || setting === existing
          }
          onClick={() => {
            if (selected && setting !== undefined) correction.mutate({ shot: selected, setting });
          }}
        >
          Save shot
        </Button>
      </div>
      {correction.isError || !selected ? (
        <p role="alert" className="text-status-warning-foreground">
          Correction unresolved. Check this shot on Bridge.
        </p>
      ) : (
        <p role="status" className="text-muted-foreground">
          {setting === undefined
            ? "Use one decimal place."
            : correction.isSuccess
              ? "Saved on Bridge. Visualizer update unverified."
              : "Only the selected shot changes."}
        </p>
      )}
    </div>
  );
}
