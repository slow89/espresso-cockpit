import {
  formatFieldValue,
  formatMachineHint,
  getMachineValue,
  type FieldSpec,
} from "@/lib/profile-fields";
import { cn } from "@/lib/utils";

interface ValueTileProps {
  isBound: boolean;
  label: string;
  onBind: () => void;
  spec: FieldSpec;
  value: number;
}

/** A number in the panel. Tapping it binds the ruler to it, marked by an amber border. */
export function ValueTile({ isBound, label, onBind, spec, value }: ValueTileProps) {
  const machineValue = getMachineValue(spec, value);
  const showsUnit = !(value === 0 && spec.zeroLabel);

  return (
    <button
      aria-pressed={isBound}
      className={cn(
        "flex min-h-[44px] min-w-0 flex-col justify-center rounded-[4px] border px-2 py-1 text-left transition",
        isBound
          ? "border-highlight/80 bg-highlight/12"
          : "border-border/50 bg-panel/80 active:bg-panel-strong/60",
      )}
      onClick={onBind}
      type="button"
    >
      <span className="truncate font-mono text-[0.66rem] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
        {label}
      </span>
      <span className="truncate font-mono text-[0.92rem] font-semibold tabular-nums leading-tight">
        {formatFieldValue(spec, value)}
        {showsUnit ? (
          <span className="ml-1 text-[0.66rem] font-medium text-muted-foreground">{spec.unit}</span>
        ) : null}
      </span>
      {machineValue == null ? null : (
        <span className="truncate font-mono text-[0.66rem] leading-tight text-muted-foreground">
          {formatMachineHint(machineValue)}
        </span>
      )}
    </button>
  );
}
