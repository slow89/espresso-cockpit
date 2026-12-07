import type { FieldFlag, FlagLevel } from "@/lib/profile-flags";
import {
  formatFieldValue,
  formatMachineHint,
  getMachineValue,
  type FieldSpec,
} from "@/lib/profile-fields";
import { cn } from "@/lib/utils";

interface ValueTileProps {
  flag: FieldFlag | null;
  isBound: boolean;
  label: string;
  onBind: () => void;
  spec: FieldSpec;
  value: number;
}

/**
 * A number in the panel. Tapping it binds the ruler to it, marked by an amber border. Under the
 * value sit its flag and what the DE1 would run: a blocking value shows only what would run.
 */
export function ValueTile({ flag, isBound, label, onBind, spec, value }: ValueTileProps) {
  const machineValue = getMachineValue(spec, value);
  const showsUnit = !(value === 0 && spec.zeroLabel);
  const notes =
    flag?.level === "blocking"
      ? [flag.note]
      : [flag?.note, machineValue == null ? null : formatMachineHint(machineValue)];
  const note = notes.filter(Boolean).join(" · ");

  return (
    <button
      aria-pressed={isBound}
      className={cn(
        "flex min-h-[44px] min-w-0 flex-col justify-center rounded-[4px] border px-2 py-0.5 text-left transition",
        isBound
          ? "border-highlight/80 bg-highlight/12"
          : cn(
              "bg-panel/80 active:bg-panel-strong/60",
              flag?.level === "blocking"
                ? "border-status-error-border"
                : flag?.level === "warning"
                  ? "border-status-warning-border"
                  : "border-border/50",
            ),
      )}
      data-flag={flag?.level}
      data-testid="value-tile"
      onClick={onBind}
      type="button"
    >
      <span className="truncate font-mono text-[0.66rem] font-semibold uppercase leading-[14px] tracking-[0.06em] text-muted-foreground">
        {label}
      </span>
      <span className="truncate font-mono text-[0.92rem] font-semibold tabular-nums leading-5">
        {formatFieldValue(spec, value)}
        {showsUnit ? (
          <span className="ml-1 text-[0.66rem] font-medium text-muted-foreground">{spec.unit}</span>
        ) : null}
      </span>
      {note ? (
        <span
          className={cn(
            "truncate font-mono text-[0.66rem] leading-[14px]",
            flagTextClassName(flag?.level),
          )}
        >
          {note}
        </span>
      ) : null}
    </button>
  );
}

export function flagTextClassName(level: FlagLevel | undefined) {
  if (level === "blocking") {
    return "text-status-error-foreground";
  }

  return level === "warning" ? "text-status-warning-foreground" : "text-muted-foreground";
}

interface FlagDotProps {
  level: FlagLevel | null;
}

/** The dot on a Step's row and column: red when blocking, amber for a warning. */
export function FlagDot({ level }: FlagDotProps) {
  if (!level) {
    return null;
  }

  return (
    <span
      aria-label={level === "blocking" ? "Blocking value" : "Warning"}
      className={cn(
        "size-2 shrink-0 rounded-full",
        level === "blocking" ? "bg-status-error-foreground" : "bg-status-warning-foreground",
      )}
      data-flag={level}
      data-testid="flag-dot"
      role="img"
    />
  );
}
