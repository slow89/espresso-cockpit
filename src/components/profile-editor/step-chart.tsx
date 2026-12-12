import { getSelectedStepIndex, type ProfileDraft } from "@/lib/profile-draft";
import { getStepFlagLevel } from "@/lib/profile-flags";
import {
  formatStepCaption,
  getStepName,
  pumpOf,
  readStepValue,
  type ProfileStep,
} from "@/lib/profile-step";
import { getStepLayout } from "@/lib/profile-step-structure";
import { cn } from "@/lib/utils";

import { FlagDot } from "./value-tile";

const AXIS_MAX = 12;
const TEMPERATURE_MIN = 75;
const TEMPERATURE_MAX = 105;
const colors = { flow: "#39c97b", pressure: "#f7b437", temperature: "#ff7b57" };

interface StepChartProps {
  current: ProfileDraft;
  onSelectStep: (stepKey: string) => void;
}

/**
 * One equal-width column per Step, drawn from the draft so it moves as values change. The target
 * jumps on a fast transition and ramps on a smooth one, a cap is dashed, and temperature is a thin
 * line on a 75–105 °C scale. Preinfusion columns are tinted, with a blue line where Pour starts, at
 * the same place as the Step list's divider. Columns keep a 44px minimum, so a long profile
 * scrolls sideways.
 */
export function StepChart({ current, onSelectStep }: StepChartProps) {
  const steps = current.draft.steps ?? [];
  const selectedIndex = getSelectedStepIndex(current);
  const { position } = getStepLayout(current).divider;

  return (
    <div
      className="flex h-[108px] shrink-0 gap-px overflow-x-auto overflow-y-hidden rounded-[3px] border border-chart-border bg-chart-border"
      data-testid="step-chart"
    >
      {steps.map((step, index) => {
        const stepKey = current.stepKeys[index] ?? `${index}`;
        const isSelected = index === selectedIndex;
        const isPreinfusion = index < position;

        return (
          <button
            aria-label={`Select Step ${index + 1}: ${getStepName(step, index)} · ${isPreinfusion ? "Preinfusion" : "Pour"}`}
            aria-pressed={isSelected}
            className={cn(
              "flex min-w-[44px] flex-1 flex-col text-left transition",
              isSelected
                ? "bg-highlight/15 shadow-[inset_0_0_0_2px_rgba(208,169,84,0.9)]"
                : isPreinfusion
                  ? "bg-status-info-foreground/10"
                  : "bg-chart-surface",
              index === position && "border-l-2 border-l-status-info-foreground",
              index === steps.length - 1 &&
                position === steps.length &&
                "border-r-2 border-r-status-info-foreground",
            )}
            data-step-column={stepKey}
            key={stepKey}
            onClick={() => onSelectStep(stepKey)}
            type="button"
          >
            <span className="flex items-center gap-1 truncate px-1 pt-0.5 font-mono text-[0.66rem] font-semibold text-muted-foreground">
              {index + 1}
              <span className="truncate font-sans font-medium text-foreground/80">
                {getStepName(step, index)}
              </span>
              <FlagDot level={getStepFlagLevel(step)} />
            </span>
            <svg
              aria-hidden
              className="min-h-0 w-full flex-1"
              preserveAspectRatio="none"
              viewBox="0 0 100 100"
            >
              <StepTrace previous={steps[index - 1]} step={step} />
            </svg>
            <span
              className="truncate px-1 pb-0.5 font-mono text-[0.66rem] tabular-nums text-muted-foreground"
              data-testid="step-caption"
            >
              {formatStepCaption(step)}
            </span>
          </button>
        );
      })}
    </div>
  );
}

interface StepTraceProps {
  previous: ProfileStep | undefined;
  step: ProfileStep;
}

function StepTrace({ previous, step }: StepTraceProps) {
  const pump = pumpOf(step);
  const isSmooth = step.transition === "smooth";
  const target = yForAxis(readStepValue(step, "target"));
  const from = previous ? yForAxis(readStepValue(previous, "target")) : yForAxis(0);
  const temperature = yForTemperature(readStepValue(step, "temperature"));
  const fromTemperature =
    previous && isSmooth ? yForTemperature(readStepValue(previous, "temperature")) : temperature;
  const cap = readStepValue(step, "cap");

  return (
    <>
      <line stroke="rgba(255,255,255,0.06)" x1="0" x2="100" y1={yForAxis(6)} y2={yForAxis(6)} />
      <polyline
        fill="none"
        points={`0,${fromTemperature} 100,${temperature}`}
        stroke={colors.temperature}
        strokeOpacity={0.7}
        strokeWidth={1.5}
        vectorEffect="non-scaling-stroke"
      />
      {cap > 0 ? (
        <line
          stroke={pump === "pressure" ? colors.flow : colors.pressure}
          strokeDasharray="3 3"
          strokeOpacity={0.8}
          strokeWidth={1.5}
          vectorEffect="non-scaling-stroke"
          x1="0"
          x2="100"
          y1={yForAxis(cap)}
          y2={yForAxis(cap)}
        />
      ) : null}
      <polyline
        fill="none"
        points={isSmooth ? `0,${from} 100,${target}` : `0,${from} 0,${target} 100,${target}`}
        stroke={colors[pump]}
        strokeWidth={2.5}
        vectorEffect="non-scaling-stroke"
      />
    </>
  );
}

function yForAxis(value: number) {
  return 100 - (Math.min(Math.max(value, 0), AXIS_MAX) / AXIS_MAX) * 92;
}

function yForTemperature(value: number) {
  const clamped = Math.min(Math.max(value, TEMPERATURE_MIN), TEMPERATURE_MAX);

  return 100 - ((clamped - TEMPERATURE_MIN) / (TEMPERATURE_MAX - TEMPERATURE_MIN)) * 92;
}
