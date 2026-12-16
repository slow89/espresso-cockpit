import { Minus, Plus } from "lucide-react";
import { useState } from "react";
import { RecipeControlButton } from "@/components/recipe/recipe-controls";
import {
  useRefreshWorkflowMutation,
  useUpdateWorkflowMutation,
  useWorkflowQuery,
} from "@/rest/queries";

import { parseGrind } from "@/lib/grind";

interface BrewGrindProps {
  disabled: boolean;
}

export function BrewGrind({ disabled }: BrewGrindProps) {
  const workflow = useWorkflowQuery();
  const refresh = useRefreshWorkflowMutation();
  const update = useUpdateWorkflowMutation();
  const [draft, setDraft] = useState<string>();
  const stored = workflow.data?.context?.grinderSetting ?? "";
  const value = draft ?? parseGrind(stored) ?? stored;
  const setting = parseGrind(value);
  const locked = disabled || refresh.isPending || update.isPending || !workflow.data;
  const failed =
    update.isError ||
    (update.isSuccess &&
      (update.data.context?.grinderSetting ?? null) !==
        (update.variables.context as { grinderSetting: string | null }).grinderSetting);

  function save(next: string | null | undefined) {
    if (locked || next === undefined) return;
    refresh.reset();
    update.mutate(
      { context: { grinderSetting: next } },
      {
        onSuccess: (saved) => {
          if ((saved.context?.grinderSetting ?? null) === next) setDraft(undefined);
        },
      },
    );
  }

  function step(direction: -1 | 1) {
    if (locked) return;
    update.reset();
    refresh.mutate(undefined, {
      onSuccess: (latest) => {
        const base = parseGrind(draft ?? latest.context?.grinderSetting ?? "");
        if (!base || (direction === -1 && Number(base) === 0)) return;
        save((Number(base) + direction / 10).toFixed(1));
      },
    });
  }

  return (
    <div className="ml-auto flex flex-wrap items-center justify-end gap-1 font-mono md:-my-2.5">
      <span className="mr-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        Grind
      </span>
      <RecipeControlButton
        ariaLabel="Decrease grind"
        className="size-10"
        disabled={locked || !setting || Number(setting) === 0}
        onClick={() => step(-1)}
      >
        <Minus className="size-4" />
      </RecipeControlButton>
      <input
        aria-label="Grind setting"
        inputMode="decimal"
        placeholder="—"
        className="h-10 w-16 rounded border border-border bg-panel-strong text-center text-lg font-semibold tabular-nums focus:border-highlight"
        value={value}
        disabled={locked}
        aria-invalid={setting === undefined}
        onChange={(event) => setDraft(event.target.value)}
        onFocus={(event) => event.target.select()}
        onBlur={(event) => {
          if (
            draft !== undefined &&
            !event.currentTarget.parentElement?.contains(event.relatedTarget)
          )
            save(setting);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
          if (event.key === "Escape") setDraft(undefined);
        }}
      />
      <RecipeControlButton
        ariaLabel="Increase grind"
        className="size-10"
        disabled={locked || !setting}
        onClick={() => step(1)}
      >
        <Plus className="size-4" />
      </RecipeControlButton>
      {setting === undefined || refresh.isError || failed || workflow.isError ? (
        <p role="alert" className="text-xs text-status-warning-foreground">
          {setting === undefined
            ? "Use one decimal place"
            : refresh.isError
              ? "Can't read grind. Nothing saved."
              : "Grind unverified"}
        </p>
      ) : null}
    </div>
  );
}
