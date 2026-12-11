import { cn } from "@/lib/utils";

interface ChoiceToggleProps<T extends string> {
  className?: string;
  label: string;
  onChange: (value: T) => void;
  options: ReadonlyArray<{ label: string; value: T }>;
  value: T;
}

/** One choice out of a few, side by side. Tapping the chosen one does nothing. */
export function ChoiceToggle<T extends string>({
  className,
  label,
  onChange,
  options,
  value,
}: ChoiceToggleProps<T>) {
  return (
    <div
      aria-label={label}
      className={cn(
        "flex min-w-0 overflow-hidden rounded-[4px] border border-border/60 bg-panel/60",
        className,
      )}
      role="group"
    >
      {options.map((option) => {
        const isChosen = option.value === value;

        return (
          <button
            aria-pressed={isChosen}
            className={cn(
              "h-9 min-w-9 flex-1 truncate border-l border-border/40 px-1 text-[0.72rem] font-medium transition first:border-l-0",
              isChosen
                ? "bg-highlight/20 text-foreground"
                : "text-muted-foreground active:bg-panel-strong/60",
            )}
            key={option.value}
            onClick={() => (isChosen ? undefined : onChange(option.value))}
            type="button"
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
