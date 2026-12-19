import { Link } from "@tanstack/react-router";
import { Droplets, Pause, Pencil, Play, Power, Scale, TriangleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { roundValue } from "@/lib/recipe-utils";
import { cn } from "@/lib/utils";
import {
  useMachineStateQuery,
  useRequestMachineStateMutation,
  useTareScaleMutation,
  useUpdateWorkflowMutation,
  useWorkflowQuery,
} from "@/rest/queries";
import { useDevicesStore } from "@/stores/devices-store";
import { type LiveConnectionState } from "@/stores/live-connection-state";
import { useMachineStore } from "@/stores/machine-store";
import { selectWaitingDraft, useProfileDraftStore } from "@/stores/profile-draft-store";
import { getScaleDeviceStatus, getScaleSnapshot, useScaleStore } from "@/stores/scale-store";
import { getDashboardActiveRecipe } from "./dashboard-view-model";

export function DashboardRecipeButton() {
  const { data: workflow } = useWorkflowQuery();
  const hasWaitingDraft = useProfileDraftStore((state) => selectWaitingDraft(state) != null);

  return (
    <Button
      asChild
      className="h-auto min-h-10 min-w-[160px] flex-1 justify-between rounded-[4px] border-border bg-panel-strong/80 px-3 py-1.5 font-mono text-[0.78rem] font-medium text-foreground hover:bg-panel-strong md:flex-none md:max-w-[280px]"
      size="sm"
      variant="outline"
    >
      <Link to="/workflows">
        <span className="min-w-0 truncate">{getDashboardActiveRecipe(workflow)}</span>
        {/* Both labels share one grid cell, so the button keeps its width when it swaps. */}
        <span className="grid font-mono text-[0.7rem] uppercase tracking-[0.08em]">
          <span
            className={cn(
              "col-start-1 row-start-1 text-muted-foreground",
              hasWaitingDraft && "invisible",
            )}
          >
            Profiles
          </span>
          <span
            className={cn(
              "col-start-1 row-start-1 inline-flex items-center justify-end gap-1 text-highlight",
              !hasWaitingDraft && "invisible",
            )}
          >
            <Pencil aria-hidden className="size-3" />
            Draft
          </span>
        </span>
      </Link>
    </Button>
  );
}

export function DevShotToggleButton() {
  const { data: snapshot } = useMachineStateQuery();
  const requestMachineStateMutation = useRequestMachineStateMutation();
  const isSimulatedShotActive = snapshot?.state.state === "espresso";
  const isDisabled = snapshot == null || requestMachineStateMutation.isPending;

  function handleToggleSimulatedShot() {
    requestMachineStateMutation.mutate(isSimulatedShotActive ? "idle" : "espresso");
  }

  return (
    <button
      aria-label={isSimulatedShotActive ? "Stop shot simulator" : "Start shot simulator"}
      className={cn(
        "flex min-h-8 min-w-[36px] shrink-0 items-center justify-center rounded-[4px] border border-border bg-panel-strong/80 px-2 text-muted-foreground transition hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50",
        isSimulatedShotActive
          ? "border-status-success-border bg-status-success-surface text-status-success-foreground"
          : "border-border/50",
      )}
      disabled={isDisabled}
      onClick={handleToggleSimulatedShot}
      title={isSimulatedShotActive ? "Stop shot simulator" : "Start shot simulator"}
      type="button"
    >
      {isSimulatedShotActive ? <Pause className="size-3" /> : <Play className="size-3" />}
    </button>
  );
}

export function ReservoirStatusCard() {
  const reservoirLevel = useMachineStore((state) => state.waterLevels?.currentLevel ?? null);
  const reservoirRefillLevel = useMachineStore((state) => state.waterLevels?.refillLevel ?? null);
  const isLow =
    reservoirLevel != null &&
    reservoirRefillLevel != null &&
    reservoirLevel <= reservoirRefillLevel;
  const hasLevel = reservoirLevel != null;
  const hasThreshold = reservoirRefillLevel != null;

  // Calculate fill percentage for the visual bar (cap at 100%)
  const fillPercent =
    hasLevel && hasThreshold && reservoirRefillLevel > 0
      ? Math.min(100, Math.round((reservoirLevel / (reservoirRefillLevel * 4)) * 100))
      : null;
  const thresholdPercent = hasThreshold ? Math.min(100, Math.round((1 / 4) * 100)) : null;

  return (
    <div
      className={cn(
        "w-[150px] shrink-0 rounded-[4px] border px-3 py-1.5",
        isLow
          ? "border-status-warning-foreground/50 bg-status-warning-surface"
          : "border-border bg-panel-strong/80",
      )}
    >
      {/* Header row: label + level value */}
      <div className="flex items-center justify-between gap-2">
        <p
          className={cn(
            "flex items-center gap-1 font-mono text-[0.74rem] font-semibold uppercase tracking-[0.08em]",
            isLow ? "text-status-warning-foreground" : "text-muted-foreground",
          )}
        >
          <Droplets
            className={cn(
              "size-3",
              isLow ? "text-status-warning-foreground" : "text-highlight-muted",
            )}
          />
          Res
        </p>
        <p
          className={cn(
            "min-w-[7ch] text-right font-mono text-[0.92rem] font-semibold tabular-nums",
            isLow ? "text-status-warning-foreground" : "text-foreground",
          )}
        >
          {formatMillimeters(reservoirLevel)}
        </p>
      </div>

      {/* Visual level bar */}
      <div className="mt-2 mb-1">
        <div className="relative h-[7px] w-full overflow-hidden rounded-full bg-border/60">
          {fillPercent != null && (
            <div
              className={cn(
                "absolute inset-y-0 left-0 rounded-full transition-all duration-500",
                isLow ? "bg-status-warning-foreground" : "bg-highlight-muted",
              )}
              style={{ width: `${fillPercent}%` }}
            />
          )}
          {thresholdPercent != null && (
            <div
              className="absolute inset-y-0 w-[2px] -translate-x-1/2 bg-muted-foreground/60"
              style={{ left: `${thresholdPercent}%` }}
              title={`Refill at ${formatMillimeters(reservoirRefillLevel)}`}
            />
          )}
        </div>
        {/* Bar legend */}
        <div className="mt-0.5 flex items-center justify-between">
          <p className="font-mono text-[0.7rem] uppercase tracking-[0.06em] text-muted-foreground/70">
            {hasThreshold ? `Refill @ ${formatMillimeters(reservoirRefillLevel)}` : "No threshold"}
          </p>
          {isLow && (
            <p className="font-mono text-[0.7rem] font-bold uppercase tracking-[0.06em] text-status-warning-foreground">
              Low
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

export function ScaleStatusCard() {
  const devicesConnection = useDevicesStore((state) => state.connection);
  const devices = useDevicesStore((state) => state.devices);
  const scaleConnection = useScaleStore((state) => state.scaleConnection);
  const scaleMessage = useScaleStore((state) => state.scaleMessage);
  const requestScaleReconnect = useDevicesStore((state) => state.requestScaleReconnect);
  const scanningDevices = useDevicesStore((state) => state.scanning);
  const isConnectingScale = useDevicesStore(
    (state) => state.connectionStatus?.phase === "connectingScale",
  );
  const tareScaleMutation = useTareScaleMutation();
  const updateWorkflowMutation = useUpdateWorkflowMutation();
  const scaleDeviceStatus = getScaleDeviceStatus(scaleMessage);
  const scaleSnapshot = getScaleSnapshot(scaleMessage);
  const hasLiveScale = scaleConnection === "live" && scaleDeviceStatus === "connected";
  const weight = hasLiveScale ? (scaleSnapshot?.weight ?? null) : null;
  const batteryLevel = hasLiveScale ? (scaleSnapshot?.batteryLevel ?? null) : null;
  const hasKnownScaleDevice = devices.some((device) => device.type === "scale");
  const status = getScaleStatus({
    devicesConnection,
    hasKnownScaleDevice,
    isConnectingScale,
    scaleConnection,
    scaleDeviceStatus,
  });
  const canUseScaleWeightForDose =
    hasLiveScale && weight != null && Number.isFinite(weight) && weight > 0;

  function handleSetDoseFromScale() {
    if (!canUseScaleWeightForDose || weight == null) {
      return;
    }

    updateWorkflowMutation.mutate({
      context: {
        targetDoseWeight: roundValue(weight, 0.1),
      },
    });
  }

  function handleRefreshScale() {
    void requestScaleReconnect({ force: true });
  }

  return (
    <div
      className={cn(
        "min-w-[min(100%,350px)] flex-[1.1] rounded-[4px] border px-3 py-1.5 md:flex-none md:w-[380px]",
        status.disconnected
          ? "border-[#aa4646] bg-[#281d1e] shadow-[inset_6px_0_0_#ff504c]"
          : "border-border bg-panel-strong/80",
      )}
    >
      <div
        className={cn(
          "grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-1 max-md:min-h-[80px]",
          status.disconnected && "h-full",
        )}
      >
        <div
          className={cn(
            "flex min-w-0 flex-wrap items-start gap-1.5",
            status.disconnected ? "row-span-2 self-center pl-[5px]" : "self-end",
          )}
        >
          <div className="min-w-0" role="status">
            <p
              className={cn(
                "flex items-center",
                hasLiveScale &&
                  "gap-1 font-mono text-[0.74rem] font-semibold uppercase tracking-[0.08em] text-muted-foreground",
                status.disconnected &&
                  "gap-[11px] text-base font-bold leading-tight tracking-[-0.45px] text-[#fffaf6] md:text-[20px]",
                !hasLiveScale &&
                  !status.disconnected &&
                  "gap-2 text-base font-semibold leading-tight text-status-warning-foreground",
              )}
            >
              {status.disconnected ? (
                <TriangleAlert
                  aria-hidden
                  className="size-[25px] shrink-0 text-[#ff6961]"
                  strokeWidth={2.7}
                />
              ) : (
                <Scale
                  aria-hidden
                  className={
                    hasLiveScale ? "size-3 text-status-info-foreground" : "size-5 shrink-0"
                  }
                />
              )}
              {status.label}
            </p>
            {status.detail && (
              <p
                className={cn(
                  "mt-0.5 truncate font-mono text-[0.74rem] uppercase tracking-[0.06em]",
                  hasLiveScale ? "text-status-info-foreground" : "text-muted-foreground",
                )}
              >
                {status.detail}
              </p>
            )}
            {!hasLiveScale && scanningDevices && <span className="sr-only"> Scanning…</span>}
          </div>
          {batteryLevel != null ? (
            <p className="shrink-0 font-mono text-[0.72rem] tabular-nums uppercase tracking-[0.06em] text-muted-foreground/90">
              {batteryLevel.toFixed(0)}%
            </p>
          ) : null}
        </div>

        {!status.disconnected && (
          <p
            className={cn(
              "col-start-1 row-start-2 whitespace-nowrap font-mono text-[1rem] font-semibold tabular-nums md:text-[1.05rem] md:max-xl:text-[1.2rem]",
              hasLiveScale ? "text-foreground" : "pl-7 text-muted-foreground",
            )}
          >
            {formatScaleWeight(weight)}
          </p>
        )}

        {!hasLiveScale ? (
          <Button
            className={cn(
              "col-start-2 row-span-2 row-start-1 h-full min-h-[80px] min-w-28 rounded-[4px] px-2",
              scanningDevices
                ? "border-transparent bg-transparent text-muted-foreground hover:bg-transparent disabled:opacity-100"
                : "bg-panel-subtle hover:bg-panel",
              status.disconnected &&
                "focus-visible:ring-[#f3a31f] focus-visible:ring-offset-[#281d1e]",
              scanningDevices &&
                status.disconnected &&
                "min-w-[118px] text-[14px] tracking-[0.12em] text-[#b4bac3]",
            )}
            aria-disabled={scanningDevices || undefined}
            aria-label="Refresh"
            disabled={devicesConnection !== "live"}
            onClick={scanningDevices ? undefined : handleRefreshScale}
            size="sm"
            variant="outline"
          >
            {scanningDevices ? <span aria-hidden>Scanning…</span> : "Refresh"}
          </Button>
        ) : (
          <div className="col-start-2 row-span-2 row-start-1 flex shrink-0 items-stretch gap-1 self-stretch justify-self-end">
            <Button
              className="h-full min-h-0 min-w-[70px] rounded-[4px] border-status-info-border bg-status-info-surface px-4 font-mono text-[0.81rem] font-semibold text-status-info-foreground hover:brightness-110"
              disabled={tareScaleMutation.isPending}
              onClick={() => tareScaleMutation.mutate()}
              size="sm"
              variant="outline"
            >
              {tareScaleMutation.isPending ? "Taring" : "Tare"}
            </Button>
            <Button
              className="h-full min-h-0 min-w-[88px] rounded-[4px] border-status-success-border bg-status-success-surface px-4 font-mono text-[0.81rem] font-semibold text-status-success-foreground hover:brightness-110"
              disabled={!canUseScaleWeightForDose || updateWorkflowMutation.isPending}
              onClick={handleSetDoseFromScale}
              size="sm"
              variant="outline"
            >
              Use dose
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

export function MachineStatusCard() {
  const liveConnection = useMachineStore((state) => state.liveConnection);
  const machineError = useMachineStore((state) => state.error);
  const { data: snapshot, error: machineQueryError } = useMachineStateQuery();
  const { error: workflowQueryError } = useWorkflowQuery();
  const requestMachineStateMutation = useRequestMachineStateMutation();
  const hasQueryError = Boolean(machineError || machineQueryError || workflowQueryError);
  const isMachinePoweredOn = snapshot?.state.state !== "sleeping";
  const isMachinePowerDisabled = snapshot == null || hasQueryError;
  const connectionLabel = getMachineConnectionLabel(liveConnection, hasQueryError);

  function handleToggleMachinePower() {
    if (snapshot == null) {
      return;
    }

    requestMachineStateMutation.mutate(snapshot.state.state === "sleeping" ? "idle" : "sleeping");
  }

  return (
    <div className="flex min-h-8 min-w-[136px] shrink-0 items-stretch justify-between gap-2 rounded-[4px] border border-border bg-panel-strong/80 px-2.5">
      <div className="flex min-w-0 items-center gap-1.5 self-center">
        <p className="shrink-0 font-mono text-[0.68rem] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
          Machine
        </p>
        {connectionLabel ? (
          <p className="truncate font-mono text-[0.67rem] font-semibold uppercase tracking-[0.06em] text-status-warning-foreground">
            {connectionLabel}
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0 self-stretch">
        <button
          aria-label={
            requestMachineStateMutation.isPending
              ? isMachinePoweredOn
                ? "Turning off machine"
                : "Turning on machine"
              : isMachinePoweredOn
                ? "Sleep machine"
                : "Wake machine"
          }
          className={cn(
            "flex h-full min-h-[44px] min-w-[52px] items-center justify-center gap-1 rounded-[4px] border px-2 transition disabled:cursor-not-allowed disabled:opacity-50",
            isMachinePoweredOn
              ? "border-status-success-border bg-status-success-surface text-status-success-foreground hover:brightness-110"
              : "border-border bg-panel-strong text-muted-foreground hover:bg-panel",
          )}
          disabled={isMachinePowerDisabled || requestMachineStateMutation.isPending}
          onClick={handleToggleMachinePower}
          type="button"
        >
          <Power className="size-4 shrink-0" />
          <span className="font-mono text-[0.7rem] font-semibold uppercase tracking-[0.06em]">
            {isMachinePoweredOn ? "Sleep" : "Wake"}
          </span>
        </button>
      </div>
    </div>
  );
}

function formatMillimeters(value: number | null) {
  if (value == null || Number.isNaN(value)) {
    return "--.- mm";
  }

  return `${value.toFixed(1)} mm`;
}

function formatScaleWeight(weight: number | null) {
  if (weight == null || Number.isNaN(weight)) {
    return "--.- g";
  }

  return `${weight.toFixed(1)} g`;
}

function getScaleStatus({
  devicesConnection,
  hasKnownScaleDevice,
  isConnectingScale,
  scaleConnection,
  scaleDeviceStatus,
}: {
  devicesConnection: LiveConnectionState;
  hasKnownScaleDevice: boolean;
  isConnectingScale: boolean;
  scaleConnection: LiveConnectionState;
  scaleDeviceStatus: "connected" | "disconnected" | null;
}) {
  if (scaleConnection === "connecting") {
    return { label: "Waiting for scale" };
  }

  if (scaleConnection === "error") {
    return { label: "Scale stream lost" };
  }

  if (scaleConnection === "idle") {
    return { label: "Scale offline" };
  }

  if (scaleDeviceStatus === "connected") {
    return { label: "Scale", detail: "Paired" };
  }

  if (devicesConnection === "live" && isConnectingScale) {
    return { label: "Connecting scale" };
  }

  if (scaleDeviceStatus == null) {
    return { label: "No scale signal" };
  }

  if (devicesConnection === "live" && !hasKnownScaleDevice) {
    return { label: "No scale paired", detail: "Pair in setup" };
  }

  return { label: "Scale disconnected", disconnected: true };
}

function getMachineConnectionLabel(liveConnection: LiveConnectionState, hasQueryError: boolean) {
  if (hasQueryError || liveConnection === "error") {
    return "Error";
  }

  if (liveConnection === "connecting") {
    return "Connecting";
  }

  if (liveConnection === "idle") {
    return "Offline";
  }

  return null;
}
