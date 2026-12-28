import { useWorkflowQuery } from "@/rest/queries";
import { getScaleSnapshot, useScaleStore } from "@/stores/scale-store";

interface DashboardTabletShotSummaryProps {
  startedAt: string | undefined;
}

const dialArc = "M 36 164 A 90.51 90.51 0 1 1 164 164";

function displayedGrams(value: number | null | undefined) {
  return value == null ? null : Number(value.toFixed(1));
}

export function DashboardTabletShotSummary({ startedAt }: DashboardTabletShotSummaryProps) {
  const { data: workflow } = useWorkflowQuery();
  const scale = useScaleStore(({ scaleConnection, scaleMessage }) =>
    scaleConnection === "live" ? getScaleSnapshot(scaleMessage) : null,
  );
  const weight =
    scale && startedAt && Date.parse(scale.timestamp) >= Date.parse(startedAt)
      ? displayedGrams(scale.weight)
      : null;
  const goal = displayedGrams(workflow?.context?.targetYield);
  const target = goal != null && goal > 0 ? goal : null;
  const dose = workflow?.context?.targetDoseWeight;
  const hasDose = dose != null && dose > 0;
  const remaining = target != null && weight != null ? target - weight : null;
  const progress = target && weight != null ? Math.min(1, Math.max(0, weight / target)) : 0;
  const value = remaining == null ? weight : Math.abs(remaining);

  return (
    <section className="brew-yield" aria-label="Cup yield" data-testid="dashboard-shot-summary">
      <h2 className="text-sm font-semibold uppercase tracking-widest text-muted-foreground">
        Cup yield
      </h2>
      <div className="brew-dial">
        <svg
          aria-hidden="true"
          viewBox="0 0 200 176"
          fill="none"
          strokeWidth="10"
          strokeLinecap="round"
        >
          <path d={dialArc} stroke="var(--border)" />
          {progress > 0 && (
            <path
              d={dialArc}
              stroke="var(--highlight)"
              pathLength="100"
              strokeDasharray={`${progress * 100} 100`}
            />
          )}
        </svg>
        <div className="brew-countdown">
          <strong>{value == null ? "—" : value.toFixed(1)}</strong>{" "}
          {value == null
            ? "No reading"
            : remaining == null
              ? "g"
              : remaining < 0
                ? "g over"
                : "g left"}
        </div>
      </div>
      <div className="brew-cup-detail">
        <p>
          {target == null
            ? "No target"
            : weight == null
              ? `Target ${target} g`
              : `${weight.toFixed(1)} g of ${target} g`}
        </p>
        <p className="text-sm text-muted-foreground">
          {hasDose ? `${dose} g in` : "Dose —"}
          {hasDose && weight != null && weight >= 0 && ` · 1:${(weight / dose).toFixed(2)}`}
        </p>
      </div>
    </section>
  );
}
