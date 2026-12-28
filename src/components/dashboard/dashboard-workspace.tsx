import { DashboardControlRail } from "@/components/dashboard/dashboard-control-rail";
import { DashboardTabletPostShotSummary } from "@/components/dashboard/dashboard-tablet-post-shot-summary";
import { DashboardTabletPrepBoard } from "@/components/dashboard/dashboard-tablet-prep-board";
import { DashboardTabletPrepStatus } from "@/components/dashboard/dashboard-tablet-prep-status";
import { DashboardTabletShotSummary } from "@/components/dashboard/dashboard-tablet-shot-summary";
import { DashboardUtilityScreen } from "@/components/dashboard/dashboard-utility-screen";
import { TelemetryChart } from "@/components/telemetry-chart";
import { getLatestShotTelemetrySegment } from "@/lib/dashboard-post-shot-summary";
import { isShotActiveMachinePhase } from "@/lib/telemetry";
import { useMachineStore } from "@/stores/machine-store";
import { useDashboardPresentationMode } from "./dashboard-view-model";
import "./dashboard-landscape.css";
import "./dashboard-live-focus.css";

export function DashboardWorkspace() {
  const presentationMode = useDashboardPresentationMode();

  if (presentationMode === "utility") {
    return (
      <section className="min-h-0 flex flex-1 flex-col">
        <DashboardUtilityScreen />
      </section>
    );
  }

  return (
    <section className="min-h-0 flex flex-1 flex-col" data-brew-mode={presentationMode}>
      {presentationMode === "shot" && (
        <div className="brew-shot-status hidden shrink-0">
          <DashboardTabletPrepStatus />
        </div>
      )}
      <div
        className="brew-desktop hidden h-full min-h-0 flex-1 xl:grid xl:grid-cols-[296px_minmax(0,1fr)] xl:grid-rows-[minmax(0,1fr)] xl:overflow-hidden"
        data-testid="dashboard-desktop-workspace"
      >
        <DashboardControlRail />
        <div className="min-w-0 flex h-full min-h-0 flex-col overflow-hidden">
          <div className="h-full min-h-0 flex-1 overflow-hidden px-4 py-4">
            <DashboardDesktopTelemetryChart />
          </div>
        </div>
      </div>

      <div className="brew-tablet flex min-h-0 flex-1 flex-col xl:hidden">
        {presentationMode === "shot" ? (
          <DashboardTabletShotWorkspace />
        ) : presentationMode === "post-shot" ? (
          <DashboardTabletPostShotSummary />
        ) : (
          <DashboardTabletPrepBoard />
        )}
      </div>
    </section>
  );
}

function DashboardTabletShotWorkspace() {
  const live = useMachineStore((state) => state.liveConnection === "live");
  const telemetry = useMachineStore((state) => state.telemetry);
  const shot = isShotActiveMachinePhase(telemetry[telemetry.length - 1])
    ? getLatestShotTelemetrySegment(telemetry)
    : [];

  return (
    <div
      className="flex h-full min-h-0 flex-1 flex-col px-2 py-2 md:px-3 md:py-3"
      data-testid="dashboard-tablet-shot-workspace"
    >
      <div className="brew-focus grid min-h-0 flex-1 gap-2.5">
        <DashboardTabletShotSummary startedAt={live ? shot[0]?.timestamp : undefined} />
        <div className="h-full min-h-0 overflow-hidden">
          <TelemetryChart
            className="rounded-[4px] border-0 bg-transparent p-0 shadow-none"
            data={shot}
            layout="tablet"
          />
        </div>
      </div>
    </div>
  );
}

function DashboardDesktopTelemetryChart() {
  const telemetry = useMachineStore((state) => state.telemetry);

  return (
    <TelemetryChart
      className="h-full rounded-[4px] border-0 bg-transparent p-0 shadow-none"
      data={telemetry}
      layout="desktop"
    />
  );
}
