import { z } from "zod";

const optionalNumber = z.number().nullish();
const optionalString = z.string().nullish();

export const machineStateSchema = z.enum([
  "booting",
  "busy",
  "idle",
  "schedIdle",
  "sleeping",
  "heating",
  "preheating",
  "espresso",
  "hotWater",
  "flush",
  "steam",
  "steamRinse",
  "skipStep",
  "cleaning",
  "descaling",
  "calibration",
  "selfTest",
  "airPurge",
  "needsWater",
  "error",
  "fwUpgrade",
]);

export const machinePhaseSchema = z.object({
  state: machineStateSchema,
  substate: z.string(),
});

export const machineSnapshotSchema = z.looseObject({
  timestamp: z.string(),
  state: machinePhaseSchema,
  flow: z.number(),
  pressure: z.number(),
  targetFlow: z.number(),
  targetPressure: z.number(),
  mixTemperature: z.number(),
  groupTemperature: z.number(),
  targetMixTemperature: z.number(),
  targetGroupTemperature: z.number(),
  profileFrame: z.number(),
  steamTemperature: z.number(),
});

export const shotStateSchema = z.object({
  event: z.enum(["state", "decision", "terminal"]),
  state: z.enum(["preheating", "pouring"]),
  timestamp: z.string().min(1),
  shotId: z
    .string()
    .regex(/^[a-zA-Z0-9_-]+$/)
    .refine((id) => id !== "latest"),
});

export type ShotState = z.infer<typeof shotStateSchema>;

export const scaleSnapshotSchema = z.looseObject({
  timestamp: z.string(),
  weight: optionalNumber,
  weightFlow: optionalNumber,
  timerValue: optionalNumber,
  batteryLevel: optionalNumber,
});

export const scaleStatusSchema = z.looseObject({
  status: z.enum(["connected", "disconnected"]),
});

export const scaleSnapshotMessageSchema = z.union([scaleSnapshotSchema, scaleStatusSchema]);

export const timeToReadyStatusSchema = z.enum([
  "reached",
  "insufficient_data",
  "not_heating",
  "heating",
]);

export const timeToReadySnapshotSchema = z.looseObject({
  currentTemp: optionalNumber,
  formattedTime: optionalString,
  heatingRate: optionalNumber,
  message: optionalString,
  remainingTimeMs: optionalNumber,
  status: timeToReadyStatusSchema,
  targetTemp: optionalNumber,
  timestamp: optionalNumber,
});

export const machineWaterLevelsSchema = z.looseObject({
  currentLevel: optionalNumber,
  refillLevel: optionalNumber,
});

export const machineCalibrationSchema = z.looseObject({
  flowMultiplier: z.number(),
});

export const heartbeatResponseSchema = z.looseObject({
  timeout: z.number(),
});

export const presenceSettingsSchema = z.looseObject({
  userPresenceEnabled: z.boolean(),
  sleepTimeoutMinutes: z.number(),
  schedules: z.array(z.unknown()).default([]),
});

export const bridgeInfoSchema = z.object({ version: z.string(), localIp: z.string().optional() });

export const bridgeSettingsSchema = z.looseObject({
  automaticUpdateCheck: z.boolean().optional(),
  chargingMode: optionalString,
  defaultSkinId: optionalString,
  gatewayMode: optionalString,
  logLevel: optionalString,
  lowBatteryBrightnessLimit: z.boolean().optional(),
  nightModeEnabled: z.boolean().optional(),
  nightModeMorningTime: optionalNumber,
  nightModeSleepTime: optionalNumber,
  preferredMachineId: optionalString,
  preferredScaleId: optionalString,
  scalePowerMode: optionalString,
  simulatedDevices: z.array(z.string()).optional(),
  themeMode: optionalString,
  volumeFlowMultiplier: optionalNumber,
  webUiPath: optionalString,
  weightFlowMultiplier: optionalNumber,
});

export const displayPlatformSupportSchema = z.looseObject({
  brightness: z.boolean(),
  wakeLock: z.boolean(),
});

export const displayStateSchema = z.looseObject({
  wakeLockEnabled: z.boolean(),
  wakeLockOverride: z.boolean(),
  brightness: z.number(),
  requestedBrightness: z.number(),
  lowBatteryBrightnessActive: z.boolean(),
  platformSupported: displayPlatformSupportSchema,
});

export const deviceSummarySchema = z.object({
  name: z.string(),
  id: z.string(),
  state: z.string(),
  type: z.string(),
});

export const devicesConnectionPhaseSchema = z.enum([
  "idle",
  "scanning",
  "connectingMachine",
  "connectingScale",
  "ready",
]);

export const devicesConnectionStatusSchema = z.looseObject({
  error: optionalString,
  foundMachines: z.array(deviceSummarySchema).default([]),
  foundScales: z.array(deviceSummarySchema).default([]),
  pendingAmbiguity: z.enum(["machinePicker", "scalePicker"]).nullish(),
  phase: devicesConnectionPhaseSchema,
});

export const devicesStateSchema = z.looseObject({
  connectionStatus: devicesConnectionStatusSchema.nullish(),
  devices: z.array(deviceSummarySchema),
  scanning: z.boolean(),
  timestamp: z.string(),
});

/**
 * A Step as the Bridge returns it. Only what's off can be null: the Bridge writes `exit`,
 * `weight`, and `limiter` as explicit nulls. Everything else passes through as stored.
 */
export const profileStepSchema = z.looseObject({
  exit: z.looseObject({}).nullish(),
  limiter: z.looseObject({}).nullish(),
  weight: optionalNumber,
});

export const workflowProfileSchema = z.looseObject({
  version: optionalString,
  title: optionalString,
  notes: optionalString,
  author: optionalString,
  beverage_type: optionalString,
  target_weight: optionalNumber,
  target_volume: optionalNumber,
  target_volume_count_start: optionalNumber,
  tank_temperature: optionalNumber,
  steps: z.array(profileStepSchema).optional(),
});

export const workflowContextSchema = z.object({
  targetDoseWeight: optionalNumber,
  targetYield: optionalNumber,
  /** Overrides the profile's Stop at volume when set. */
  targetWaterVolume: optionalNumber,
  grinderModel: optionalString,
  grinderSetting: optionalString,
  coffeeName: optionalString,
  coffeeRoaster: optionalString,
  finalBeverageType: optionalString,
});

export const workflowSettingsSchema = z.object({
  targetTemperature: optionalNumber,
  duration: optionalNumber,
  flow: optionalNumber,
  volume: optionalNumber,
});

export const workflowRecordSchema = z.object({
  id: z.string().nullish(),
  name: optionalString,
  description: optionalString,
  profile: workflowProfileSchema.optional(),
  context: workflowContextSchema.optional(),
  steamSettings: workflowSettingsSchema.optional(),
  hotWaterData: workflowSettingsSchema.optional(),
  rinseData: workflowSettingsSchema.optional(),
});

export const profileRecordSchema = z.object({
  id: z.string(),
  profile: workflowProfileSchema,
  metadataHash: z.string().nullish(),
  compoundHash: z.string().nullish(),
  parentId: z.string().nullish(),
  visibility: z.enum(["visible", "hidden", "deleted"]).nullish(),
  isDefault: z.boolean().nullish(),
  createdAt: z.string().nullish(),
  updatedAt: z.string().nullish(),
  metadata: z.record(z.string(), z.unknown()).nullish(),
});

export const bundledManifestEntrySchema = z.looseObject({
  filename: z.string(),
});

export const visualizerPluginSettingsSchema = z.looseObject({
  Username: optionalString,
  Password: optionalString,
  AutoUpload: z.boolean().optional(),
  LengthThreshold: optionalNumber,
});

export const visualizerCredentialCheckSchema = z.looseObject({
  valid: z.boolean(),
});

export const visualizerImportResultSchema = z.looseObject({
  success: z.boolean().optional(),
  profileTitle: optionalString,
  profileId: optionalString,
  shotId: optionalString,
  workflowResult: profileRecordSchema,
  error: optionalString,
});

export const shotSummarySchema = z
  .object({
    id: z.string().nullish(),
    timestamp: z.string().nullish(),
    workflow: workflowRecordSchema.optional(),
  })
  .catchall(z.unknown());

export const latestShotResponseSchema = shotSummarySchema.nullable();

export const shotScaleMeasurementSchema = z.looseObject({
  timestamp: z.string(),
  weight: optionalNumber,
  weightFlow: optionalNumber,
  timerValue: optionalNumber,
  batteryLevel: optionalNumber,
});

export const shotMeasurementSchema = z.object({
  machine: machineSnapshotSchema,
  scale: shotScaleMeasurementSchema.nullish(),
  volume: optionalNumber,
});

export const shotDetailSchema = z
  .object({
    id: z.string().nullish(),
    timestamp: z.string().nullish(),
    measurements: z.array(shotMeasurementSchema),
    workflow: workflowRecordSchema.optional(),
  })
  .catchall(z.unknown());

export const shotListResponseSchema = z
  .union([
    z.array(shotSummarySchema),
    z.object({
      items: z.array(shotSummarySchema),
      total: optionalNumber,
      limit: optionalNumber,
      offset: optionalNumber,
    }),
  ])
  .transform((value) => {
    if (Array.isArray(value)) {
      return {
        items: value,
        total: value.length,
        limit: value.length,
        offset: 0,
      };
    }

    const itemCount = value.items.length;

    return {
      items: value.items,
      total: value.total ?? itemCount,
      limit: value.limit ?? itemCount,
      offset: value.offset ?? 0,
    };
  });

export const machineStateChangeSchema = z.enum([
  "idle",
  "sleeping",
  "espresso",
  "steam",
  "hotWater",
  "flush",
]);

export const deviceSummaryListSchema = z.array(deviceSummarySchema);
export const profileRecordListSchema = z.array(profileRecordSchema);
export const bundledManifestSchema = z.array(bundledManifestEntrySchema);

export type MachineState = z.infer<typeof machineStateSchema>;
export type MachinePhase = z.infer<typeof machinePhaseSchema>;
export type MachineSnapshot = z.infer<typeof machineSnapshotSchema>;
export type ScaleSnapshot = z.infer<typeof scaleSnapshotSchema>;
export type ScaleSnapshotMessage = z.infer<typeof scaleSnapshotMessageSchema>;
export type TimeToReadySnapshot = z.infer<typeof timeToReadySnapshotSchema>;
export type MachineWaterLevels = z.infer<typeof machineWaterLevelsSchema>;
export type MachineCalibration = z.infer<typeof machineCalibrationSchema>;
export type HeartbeatResponse = z.infer<typeof heartbeatResponseSchema>;
export type PresenceSettings = z.infer<typeof presenceSettingsSchema>;
export type BridgeSettings = z.infer<typeof bridgeSettingsSchema>;
export type DisplayPlatformSupport = z.infer<typeof displayPlatformSupportSchema>;
export type DisplayState = z.infer<typeof displayStateSchema>;
export type DeviceSummary = z.infer<typeof deviceSummarySchema>;
export type DevicesConnectionPhase = z.infer<typeof devicesConnectionPhaseSchema>;
export type DevicesConnectionStatus = z.infer<typeof devicesConnectionStatusSchema>;
export type DevicesState = z.infer<typeof devicesStateSchema>;
export type WorkflowProfile = z.infer<typeof workflowProfileSchema>;
export type WorkflowContext = z.infer<typeof workflowContextSchema>;
export type WorkflowSettings = z.infer<typeof workflowSettingsSchema>;
export type WorkflowRecord = z.infer<typeof workflowRecordSchema>;
export type ProfileRecord = z.infer<typeof profileRecordSchema>;
export type BundledManifestEntry = z.infer<typeof bundledManifestEntrySchema>;
export type VisualizerPluginSettings = z.infer<typeof visualizerPluginSettingsSchema>;
export type VisualizerCredentialCheck = z.infer<typeof visualizerCredentialCheckSchema>;
export type VisualizerImportResult = z.infer<typeof visualizerImportResultSchema>;
export type ShotRecord = z.infer<typeof shotSummarySchema>;
export type LatestShotResponse = z.infer<typeof latestShotResponseSchema>;
export type ShotMeasurement = z.infer<typeof shotMeasurementSchema>;
export type ShotDetailRecord = z.infer<typeof shotDetailSchema>;
export type ShotListResponse = z.infer<typeof shotListResponseSchema>;
export type MachineStateChange = z.infer<typeof machineStateChangeSchema>;
