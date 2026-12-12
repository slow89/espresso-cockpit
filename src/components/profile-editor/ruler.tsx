import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { Minus, Plus } from "lucide-react";

import {
  fineStepAt,
  formatFieldValue,
  formatMachineHint,
  getMachineValue,
  listRulerTicks,
  offsetOnGrid,
  RULER_TICK_PX,
  type FieldSpec,
} from "@/lib/profile-fields";
import { cn } from "@/lib/utils";

const TICKS_EACH_SIDE = 40;
const HOLD_DELAY_MS = 400;
const FIRST_REPEAT_MS = 180;
const FASTEST_REPEAT_MS = 45;

export interface RulerBinding {
  /** What the value belongs to, such as the Step's name. */
  context: string;
  spec: FieldSpec;
  value: number;
}

interface RulerProps {
  binding: RulerBinding | null;
  onChange: (value: number) => void;
  /** Moves by the coarse step from the latest value. Returns whether it can move further. */
  onNudge: (direction: 1 | -1) => boolean;
}

/**
 * The strip along the bottom of the editor that changes whichever value is bound to it. Dragging
 * moves one fine step per tick, and the ends move by the coarse step, so the keyboard never opens
 * for a number.
 */
export function Ruler({ binding, onChange, onNudge }: RulerProps) {
  // Temporary interaction state: where the current drag started.
  const [drag, setDrag] = useState<{
    pointerId: number;
    startValue: number;
    startX: number;
  } | null>(null);

  if (!binding) {
    return (
      <div
        className="flex h-[116px] shrink-0 items-center justify-center border-t border-border/50 bg-panel-strong/70 font-mono text-[0.74rem] text-muted-foreground"
        data-testid="ruler"
      >
        Tap a value to change it here
      </div>
    );
  }

  const { context, spec, value } = binding;
  const machineValue = getMachineValue(spec, value);

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({ pointerId: event.pointerId, startValue: value, startX: event.clientX });
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    if (drag?.pointerId !== event.pointerId) {
      return;
    }

    // The rail moves under a fixed needle, so dragging left raises the value.
    const ticks = Math.round((drag.startX - event.clientX) / RULER_TICK_PX);
    const next = offsetOnGrid(spec, drag.startValue, ticks);

    if (next !== value) {
      onChange(next);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const direction = { ArrowDown: -1, ArrowLeft: -1, ArrowRight: 1, ArrowUp: 1 }[event.key];

    if (direction) {
      event.preventDefault();
      onChange(offsetOnGrid(spec, value, direction));
    }
  }

  return (
    <div
      className="flex h-[116px] shrink-0 flex-col border-t border-border/50 bg-panel-strong/70"
      data-testid="ruler"
    >
      <div className="flex items-baseline justify-between gap-3 px-3 pt-1.5">
        <p className="min-w-0 truncate font-mono text-[0.74rem] font-semibold uppercase tracking-[0.08em] text-foreground">
          {context} · {spec.label}
          <span className="ml-2 text-[0.68rem] font-medium normal-case tracking-normal text-muted-foreground">
            drag · tick {fineStepAt(spec, value)} {spec.unit} · {spec.min}–{spec.max}
          </span>
        </p>
        <p
          className="shrink-0 font-mono text-[1.25rem] font-semibold tabular-nums leading-none"
          data-testid="ruler-value"
        >
          {formatFieldValue(spec, value)}
          <span className="ml-1 text-[0.72rem] font-medium text-muted-foreground">{spec.unit}</span>
          {machineValue == null ? null : (
            <span className="ml-2 text-[0.68rem] font-medium text-muted-foreground">
              {formatMachineHint(machineValue)}
            </span>
          )}
        </p>
      </div>

      <div className="mt-1 grid min-h-0 flex-1 grid-cols-[52px_minmax(0,1fr)_52px] gap-1 px-3 pb-2">
        <HoldButton
          disabled={value <= spec.min}
          label={`Decrease by ${spec.coarseStep} ${spec.unit}`}
          onFire={() => onNudge(-1)}
        >
          <Minus aria-hidden className="size-4" />
        </HoldButton>
        <div
          aria-label={`${context} ${spec.label}`}
          aria-valuemax={spec.max}
          aria-valuemin={spec.min}
          aria-valuenow={value}
          aria-valuetext={`${formatFieldValue(spec, value)} ${spec.unit}`}
          className="relative cursor-ew-resize touch-none select-none overflow-hidden rounded-[4px] border border-border/60 bg-background outline-none focus-visible:border-highlight"
          data-testid="ruler-rail"
          onKeyDown={handleKeyDown}
          onLostPointerCapture={() => setDrag(null)}
          onPointerCancel={() => setDrag(null)}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={() => setDrag(null)}
          role="slider"
          tabIndex={0}
        >
          {listRulerTicks(spec, value, TICKS_EACH_SIDE).map((tick) => (
            <div
              className="absolute left-1/2 top-0 flex h-full w-0 flex-col items-center"
              key={tick.value}
              style={{ transform: `translateX(${tick.offsetPx}px)` }}
            >
              <div
                className={cn(
                  "w-px shrink-0",
                  tick.tier === "label" && "h-7 bg-foreground/80",
                  tick.tier === "coarse" && "h-4 bg-foreground/45",
                  tick.tier === "fine" && "h-2.5 bg-foreground/20",
                  !tick.inRange && "bg-foreground/10",
                )}
              />
              {tick.label != null ? (
                <span
                  className={cn(
                    "mt-0.5 font-mono text-[0.66rem] tabular-nums",
                    tick.inRange ? "text-muted-foreground" : "text-muted-foreground/35",
                  )}
                >
                  {tick.label}
                </span>
              ) : null}
            </div>
          ))}
          <div className="pointer-events-none absolute inset-y-0 left-1/2 w-[2px] -translate-x-1/2 bg-highlight shadow-[0_0_6px_rgba(208,169,84,0.6)]" />
        </div>
        <HoldButton
          disabled={value >= spec.max}
          label={`Increase by ${spec.coarseStep} ${spec.unit}`}
          onFire={() => onNudge(1)}
        >
          <Plus aria-hidden className="size-4" />
        </HoldButton>
      </div>
    </div>
  );
}

interface HoldButtonProps {
  children: ReactNode;
  disabled: boolean;
  label: string;
  /** Returns whether holding should keep firing. */
  onFire: () => boolean;
}

/** Fires on press, then repeats while held, faster the longer it's held. */
function HoldButton({ children, disabled, label, onFire }: HoldButtonProps) {
  // A browser timer handle, not render state: holding re-arms it on every repeat.
  const timer = useRef<number | undefined>(undefined);

  function stop() {
    window.clearTimeout(timer.current);
    timer.current = undefined;
  }

  function handlePointerDown(event: PointerEvent<HTMLButtonElement>) {
    const button = event.currentTarget;

    button.setPointerCapture(event.pointerId);
    stop();

    if (onFire()) {
      timer.current = window.setTimeout(
        () => repeatWhileHeld(timer, button, onFire, FIRST_REPEAT_MS),
        HOLD_DELAY_MS,
      );
    }
  }

  return (
    <button
      aria-label={label}
      className="flex touch-none select-none items-center justify-center rounded-[4px] border border-border bg-panel-muted transition active:border-highlight/60 active:bg-highlight/25 disabled:opacity-40"
      disabled={disabled}
      // A click from the keyboard has no pointer press to fire it.
      onClick={(event) => (event.detail === 0 ? onFire() : undefined)}
      onContextMenu={(event) => event.preventDefault()}
      onLostPointerCapture={stop}
      onPointerCancel={stop}
      onPointerDown={handlePointerDown}
      onPointerUp={stop}
      title={label}
      type="button"
    >
      {children}
    </button>
  );
}

/**
 * Fires again after `delayMs`, a little sooner each time, until `onFire` says to stop or the button
 * leaves the page mid-press, say when the editor closes. Kept outside the component, since the
 * React Compiler can't compile a component's function that calls itself.
 */
function repeatWhileHeld(
  timer: { current: number | undefined },
  button: HTMLButtonElement,
  onFire: () => boolean,
  delayMs: number,
) {
  timer.current = window.setTimeout(() => {
    if (button.isConnected && onFire()) {
      repeatWhileHeld(timer, button, onFire, Math.max(FASTEST_REPEAT_MS, delayMs * 0.8));
    } else {
      timer.current = undefined;
    }
  }, delayMs);
}
