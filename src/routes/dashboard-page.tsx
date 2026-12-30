import { useEffect, useState } from "react";

import { DashboardSleepScreen } from "@/components/dashboard/dashboard-sleep-screen";
import { DashboardStartup } from "@/components/dashboard/dashboard-startup";
import { DashboardTopBar } from "@/components/dashboard/dashboard-top-bar";
import { DashboardWaterAlertOverlay } from "@/components/dashboard/dashboard-water-alert-overlay";
import { DashboardWorkspace } from "@/components/dashboard/dashboard-workspace";
import { cn } from "@/lib/utils";
import {
  useMachineStateQuery,
  useRequestMachineStateMutation,
  useWorkflowQuery,
} from "@/rest/queries";
import { useMachineStore } from "@/stores/machine-store";
import { getScaleDeviceStatus, useScaleStore } from "@/stores/scale-store";

type Startup = { deadline: number; sawAwake: boolean } | "loading" | "playing" | null;

export function DashboardPage() {
  const { data: snapshot, error: machineQueryError } = useMachineStateQuery();
  const { error: workflowError } = useWorkflowQuery();
  const { isPending, isSuccess, isError, mutate, reset } = useRequestMachineStateMutation();
  const offline = useMachineStore(
    ({ liveConnection, waterConnection, error }) =>
      liveConnection !== "live" || waterConnection === "error" || Boolean(error),
  );
  const scaleError = useScaleStore(({ scaleConnection }) => scaleConnection === "error");
  const lowWater = useMachineStore(
    ({ waterLevels }) =>
      waterLevels?.currentLevel != null &&
      waterLevels.refillLevel != null &&
      waterLevels.currentLevel <= waterLevels.refillLevel,
  );
  const state = snapshot?.state.state;
  const blocked = lowWater || offline || scaleError || Boolean(machineQueryError || workflowError);
  const allowStartup =
    !blocked && (state === "idle" || state === "heating" || state === "preheating");
  const waitingForWake = !blocked && state === "sleeping";

  // A late refresh must never extend the original tap's eligibility or unlock a pending command.
  const [startup, setStartup] = useState<Startup>(null);
  const pendingIntro = startup !== null && typeof startup === "object";

  // Bridge disconnects the scale for sleep. Only a new loss should interrupt a wake.
  useEffect(() => {
    return useScaleStore.subscribe((current, previous) => {
      if (
        getScaleDeviceStatus(previous.scaleMessage) === "connected" &&
        getScaleDeviceStatus(current.scaleMessage) === "disconnected"
      ) {
        setStartup(null);
      }
    });
  }, []);

  useEffect(() => {
    if (startup === null) return;
    if (!pendingIntro) {
      if (!isSuccess || !allowStartup) setStartup(null);
      return;
    }

    const remaining = startup.deadline - performance.now();
    const canWait = waitingForWake && !startup.sawAwake;
    const cancel = () => setStartup(null);
    if (remaining <= 0 || document.hidden || isError || (!allowStartup && !canWait)) {
      cancel();
      return;
    }
    if (isSuccess && allowStartup) {
      setStartup("loading");
      return;
    }

    if (allowStartup && !startup.sawAwake) {
      setStartup({ ...startup, sawAwake: true });
    }
    const timeout = window.setTimeout(cancel, remaining);
    document.addEventListener("visibilitychange", cancel);
    return () => {
      window.clearTimeout(timeout);
      document.removeEventListener("visibilitychange", cancel);
    };
  }, [allowStartup, isError, isSuccess, pendingIntro, startup, waitingForWake]);

  if (state === "sleeping") {
    const waking = isPending || pendingIntro;
    return (
      <DashboardSleepScreen
        disabled={waking}
        hasError={Boolean(machineQueryError)}
        isPending={waking}
        onWake={() => {
          if (waitingForWake && !document.hidden) {
            setStartup({ deadline: performance.now() + 1000, sawAwake: false });
          }
          mutate("idle");
        }}
      />
    );
  }

  function cancelPendingIntro() {
    if (pendingIntro || startup === "loading") setStartup(null);
  }

  const showStartup = isSuccess && allowStartup && (startup === "loading" || startup === "playing");
  return (
    <div>
      <DashboardWaterAlertOverlay />
      {showStartup && (
        <DashboardStartup
          onDone={reset}
          onPlaying={() => setStartup("playing")}
          playing={startup === "playing"}
        />
      )}
      <div
        className={cn(
          "app-shell flex flex-col overflow-hidden border-b border-border/30 bg-shell",
          showStartup && startup === "playing" && "invisible",
        )}
        onClickCapture={cancelPendingIntro}
        onKeyDownCapture={cancelPendingIntro}
        onPointerDownCapture={cancelPendingIntro}
      >
        <DashboardTopBar />
        <DashboardWorkspace />
      </div>
    </div>
  );
}
