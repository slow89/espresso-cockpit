import { useId, useState, type PointerEvent } from "react";
import { scaleLinear } from "@visx/scale";
import { AreaClosed, LinePath } from "@visx/shape";

import {
  formatTelemetryClock,
  getTelemetrySeriesDefinition,
  type TelemetrySample,
} from "@/lib/telemetry";
import {
  compactStateLabel,
  formatMachinePhase,
  findNearestSampleIndex,
  getPhaseSegments,
  getSampleXValue,
  getTimelineTicks,
  useElementSize,
} from "./shared";

const lanes = [
  { series: getTelemetrySeriesDefinition("pressure")!, label: "Pressure", ceiling: 10 },
  { series: getTelemetrySeriesDefinition("flow")!, label: "Flow", ceiling: 6 },
  { series: getTelemetrySeriesDefinition("weight")!, label: "Yield", ceiling: 40 },
];

interface ShotReviewProps {
  data: TelemetrySample[];
}

export function ShotReview({ data }: ShotReviewProps) {
  return data.length ? (
    <RecordedShot data={data} />
  ) : (
    <p className="grid h-full place-items-center text-muted-foreground">No recorded telemetry</p>
  );
}

function RecordedShot({ data }: ShotReviewProps) {
  const [ref, size] = useElementSize<HTMLDivElement>();
  const [selected, setSelected] = useState<number | null>(null);
  const id = useId();
  const last = data.length - 1;
  const index = Math.min(selected ?? last, last);
  const sample = data[index]!;
  const phase = compactStateLabel(formatMachinePhase(sample.state, sample.substate));
  const seconds = (point: TelemetrySample) => getSampleXValue(point, true);
  const duration = seconds(data[last]!);
  const time = seconds(sample);
  const width = size.width || 600;
  const height = size.height || 320;
  const small = width < 520;
  const left =
    small && !data.some(({ weight }) => weight != null && Math.ceil(weight) >= 100) ? 27 : 36;
  const right = width - (small ? 98 : 136);
  const short = height < 230;
  const top = short ? 38 : 44;
  const gap = short ? 14 : 22;
  const bottom = height - (short ? 25 : 42);
  const laneHeight = (bottom - top + gap) / lanes.length;
  const plotHeight = laneHeight - gap;
  const scale = scaleLinear<number>({
    domain: [0, duration || 1],
    range: [left, right],
  });
  const x = (point: TelemetrySample) => scale(seconds(point));
  const phases = getPhaseSegments(data, true, duration);
  const ticks = getTimelineTicks(duration, right - left >= 360 ? 6 : 3);
  const readings = lanes.map(({ series, label, ceiling }) => {
    const value = series.accessor(sample);
    const reading = value != null && Number.isFinite(value) ? value.toFixed(series.digits) : null;
    return { series, label, ceiling, reading };
  });

  function scrub(event: PointerEvent<HTMLDivElement>) {
    const offset = event.clientX - event.currentTarget.getBoundingClientRect().left;
    setSelected(findNearestSampleIndex(data, offset, scale, true));
  }

  return (
    <section className="flex h-full min-h-0 flex-col" aria-label="espresso telemetry monitor">
      <div className="flex shrink-0 items-center gap-3 border-b border-border py-1.5 text-sm">
        <strong className="font-mono text-base tabular-nums">{formatTelemetryClock(time)}</strong>
        <span className="truncate">{phase}</span>
        <span className="ml-auto shrink-0 text-xs text-muted-foreground">Drag to inspect</span>
      </div>
      <div
        ref={ref}
        className="min-h-0 flex-1 cursor-crosshair select-none rounded-sm focus-visible:ring-2 focus-visible:ring-highlight"
        style={{ touchAction: "pan-y" }}
        role="slider"
        tabIndex={0}
        aria-label="Shot time"
        aria-valuemin={0}
        aria-valuemax={duration}
        aria-valuenow={time}
        aria-valuetext={[
          `${time.toFixed(1)} s`,
          phase,
          ...readings.map(
            ({ label, series, reading }) =>
              `${label} ${reading == null ? "unavailable" : reading + " " + series.unit}`,
          ),
        ].join(", ")}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          scrub(event);
        }}
        onPointerMove={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) scrub(event);
        }}
        onKeyDown={(event) => {
          switch (event.key) {
            case "Home":
              setSelected(0);
              break;
            case "End":
              setSelected(null);
              break;
            case "ArrowLeft":
            case "ArrowDown":
              setSelected(Math.max(0, index - 1));
              break;
            case "ArrowRight":
            case "ArrowUp":
              setSelected(Math.min(last, index + 1));
              break;
            default:
              return;
          }
          event.preventDefault();
        }}
      >
        <svg
          aria-hidden="true"
          width="100%"
          height="100%"
          className="block text-muted-foreground"
          fill="currentColor"
          fontSize={12}
        >
          {phases.map(({ label, startX, endX }, i) => {
            const span = scale(endX) - scale(startX);
            const active =
              time >= startX &&
              (time < endX ||
                (i === phases.length - 1 &&
                  time === duration &&
                  phase === compactStateLabel(label)));
            const name = compactStateLabel(label);
            const title = name === "Preinfusion" && span < 84 ? "Preinf." : name;
            return (
              <g key={i} fill={active ? "var(--highlight)" : "currentColor"}>
                <rect
                  x={scale(startX)}
                  y={short ? 2 : 7}
                  width={Math.max(0, span - 2)}
                  height={22}
                  rx={2}
                  opacity={active ? 0.18 : 0.08}
                />
                {span > title.length * 7 + 10 && (
                  <text
                    x={scale(startX) + span / 2}
                    y={short ? 17 : 22}
                    textAnchor="middle"
                    fontWeight={600}
                  >
                    {title}
                  </text>
                )}
                {i > 0 && (
                  <line
                    x1={scale(startX)}
                    x2={scale(startX)}
                    y1={30}
                    y2={bottom}
                    stroke="currentColor"
                    strokeDasharray="3 4"
                    opacity={0.3}
                  />
                )}
              </g>
            );
          })}
          {(duration ? ticks : [0]).map((tick) => (
            <g key={tick}>
              <line
                x1={scale(tick)}
                x2={scale(tick)}
                y1={top}
                y2={bottom}
                stroke="currentColor"
                opacity={0.12}
              />
              <text
                x={scale(tick)}
                y={height - (short ? 5 : 16)}
                textAnchor="middle"
                className="font-mono"
              >
                {Number(tick.toFixed(duration < 0.1 ? 3 : 1))}s
              </text>
            </g>
          ))}
          <line
            x1={x(sample)}
            x2={x(sample)}
            y1={top - 8}
            y2={bottom}
            stroke="var(--foreground)"
            opacity={0.65}
          />
          {readings.map(({ series, label, ceiling, reading }, i) => {
            const { color, unit, accessor } = series;
            const values = data
              .map(accessor)
              .filter((v): v is number => v != null && Number.isFinite(v));
            const low = Math.min(0, Math.floor(Math.min(...values)));
            const high = Math.max(ceiling, Math.ceil(Math.max(...values)));
            const yScale = scaleLinear<number>({ domain: [low, high], range: [plotHeight, 0] });
            const y = (point: TelemetrySample) => yScale(accessor(point) ?? 0);
            const defined = (point: TelemetrySample) => Number.isFinite(accessor(point));
            const gradient = id + series.id;
            return (
              <g key={series.id} transform={`translate(0 ${top + i * laneHeight})`}>
                <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
                  <stop stopColor={color} stopOpacity={0.17} />
                  <stop offset="1" stopColor={color} stopOpacity={0.01} />
                </linearGradient>
                {[low, high].map((value) => (
                  <g key={value}>
                    <text x={left - 7} y={yScale(value) + 4} textAnchor="end" className="font-mono">
                      {value}
                    </text>
                    <line
                      x1={left}
                      x2={right}
                      y1={yScale(value)}
                      y2={yScale(value)}
                      stroke="currentColor"
                      opacity={0.2}
                    />
                  </g>
                ))}
                <AreaClosed
                  data={data}
                  defined={defined}
                  x={x}
                  y={y}
                  yScale={yScale}
                  fill={`url(#${gradient})`}
                />
                <LinePath
                  data={data}
                  defined={defined}
                  x={x}
                  y={y}
                  stroke={color}
                  strokeWidth={2.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {reading != null && (
                  <circle
                    cx={x(sample)}
                    cy={y(sample)}
                    r={5}
                    fill={color}
                    stroke="var(--chart-surface)"
                    strokeWidth={2}
                  />
                )}
                <g transform={`translate(${right + (small ? 15 : 24)} ${plotHeight / 2})`}>
                  <text fill={color} fontWeight={700} letterSpacing="1" y={-6}>
                    {label.toUpperCase()}
                  </text>
                  <text y={small ? 17 : 23} fill="var(--foreground)" className="font-mono">
                    <tspan fontSize={small ? 20 : 28} fontWeight={600}>
                      {reading ?? "—"}
                    </tspan>
                    <tspan dx={4} fontSize={small ? 12 : 13}>
                      {unit}
                    </tspan>
                  </text>
                </g>
              </g>
            );
          })}
        </svg>
      </div>
    </section>
  );
}
