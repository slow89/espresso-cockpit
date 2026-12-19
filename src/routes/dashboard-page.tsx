import { useEffect } from "react";

import { DashboardSleepScreen } from "@/components/dashboard/dashboard-sleep-screen";
import { DashboardStartup } from "@/components/dashboard/dashboard-startup";
import { DashboardTopBar } from "@/components/dashboard/dashboard-top-bar";
import { DashboardWaterAlertOverlay } from "@/components/dashboard/dashboard-water-alert-overlay";
import { DashboardWorkspace } from "@/components/dashboard/dashboard-workspace";
import { useMachineStateQuery, useRequestMachineStateMutation } from "@/rest/queries";
import { useMachineStore } from "@/stores/machine-store";

export function DashboardPage() {
  const { data: snapshot, error: machineQueryError } = useMachineStateQuery();
  const { isPending, isSuccess, mutate, reset } = useRequestMachineStateMutation();
  const lowWater = useMachineStore(
    ({ waterLevels }) =>
      waterLevels?.currentLevel != null &&
      waterLevels.refillLevel != null &&
      waterLevels.currentLevel <= waterLevels.refillLevel,
  );
  const state = snapshot?.state.state;
  const allowStartup =
    !lowWater &&
    !machineQueryError &&
    (state === "idle" || state === "heating" || state === "preheating");

  // Consume a blocked wake so a later refill or unrelated transition cannot replay it.
  useEffect(() => {
    if (isSuccess && !allowStartup) reset();
  }, [allowStartup, isSuccess, reset]);

  if (state === "sleeping") {
    return (
      <DashboardSleepScreen
        disabled={isPending}
        hasError={Boolean(machineQueryError)}
        isPending={isPending}
        onWake={() => mutate("idle")}
      />
    );
  }

  return (
    <div>
      <DashboardWaterAlertOverlay />
      <div className="app-shell flex flex-col overflow-hidden border-b border-border/30 bg-shell">
        <DashboardTopBar />
        {isSuccess && allowStartup && <DashboardStartup onDone={reset} />}
        <DashboardWorkspace />
      </div>
    </div>
  );
}
