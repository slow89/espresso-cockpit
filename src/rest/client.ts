import { type z } from "zod";

import {
  bridgeInfoSchema,
  bridgeSettingsSchema,
  displayStateSchema,
  heartbeatResponseSchema,
  latestShotResponseSchema,
  machineCalibrationSchema,
  machineSnapshotSchema,
  machineStateChangeSchema,
  presenceSettingsSchema,
  bundledManifestSchema,
  profileRecordListSchema,
  profileRecordSchema,
  shotDetailSchema,
  shotListResponseSchema,
  visualizerCredentialCheckSchema,
  visualizerImportResultSchema,
  visualizerPluginSettingsSchema,
  workflowRecordSchema,
  type ShotRecord,
  type WorkflowProfile,
} from "@/rest/types";

export class BridgeClientError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = "BridgeClientError";
  }
}

export function normalizeGatewayUrl(url: string) {
  return url.trim().replace(/\/+$/, "");
}

export function toWebSocketUrl(url: string) {
  return normalizeGatewayUrl(url).replace(/^http/i, "ws");
}

/** The Bridge's error bodies are `{error, message}`, with the detail in `message`. */
function readErrorMessage(errorBody: string) {
  try {
    const parsedError = JSON.parse(errorBody) as {
      error?: unknown;
      message?: unknown;
    };

    for (const candidate of [parsedError.message, parsedError.error]) {
      if (typeof candidate === "string" && candidate) {
        return candidate;
      }
    }
  } catch {
    // A plain-text body is the message itself.
  }

  return errorBody;
}

async function parseResponse<TSchema extends z.ZodTypeAny>(
  response: Response,
  schema: TSchema,
): Promise<z.infer<TSchema>> {
  if (!response.ok) {
    let message = `Request failed with status ${response.status}`;

    if (typeof response.text === "function") {
      const errorBody = await response.text();

      if (errorBody) {
        message = readErrorMessage(errorBody);
      }
    }

    throw new BridgeClientError(message, response.status);
  }

  const parsed = schema.safeParse(await response.json());

  if (!parsed.success) {
    throw new BridgeClientError(parsed.error.message, response.status);
  }

  return parsed.data;
}

async function ensureResponseOk(response: Response, fallbackMessage: string) {
  if (response.ok) {
    return;
  }

  let message = fallbackMessage;

  if (typeof response.text === "function") {
    const errorBody = await response.text();

    if (errorBody) {
      message = readErrorMessage(errorBody);
    }
  }

  throw new BridgeClientError(message, response.status);
}

async function parseOptionalResponse<TSchema extends z.ZodTypeAny>(
  response: Response,
  schema: TSchema,
  fallbackMessage: string,
): Promise<z.infer<TSchema> | null> {
  await ensureResponseOk(response, fallbackMessage);

  if (response.status === 204) {
    return null;
  }

  const body = await response.text();

  if (!body.trim()) {
    return null;
  }

  let json: unknown;

  try {
    json = JSON.parse(body);
  } catch {
    throw new BridgeClientError(body, response.status);
  }

  if (json == null) {
    return null;
  }

  const parsed = schema.safeParse(json);

  if (!parsed.success) {
    throw new BridgeClientError(parsed.error.message, response.status);
  }

  return parsed.data;
}

export function createBridgeClient(baseUrl: string) {
  const origin = normalizeGatewayUrl(baseUrl);

  async function request<TSchema extends z.ZodTypeAny>(
    path: string,
    schema: TSchema,
    init?: RequestInit,
  ) {
    const response = await fetch(`${origin}${path}`, {
      headers: {
        "Content-Type": "application/json",
        ...init?.headers,
      },
      ...init,
    });

    return parseResponse(response, schema);
  }

  return {
    origin,
    async getInfo() {
      return request("/api/v1/info", bridgeInfoSchema, { signal: AbortSignal.timeout(5000) });
    },
    async getMachineState() {
      return request("/api/v1/machine/state", machineSnapshotSchema);
    },
    async getWorkflow() {
      return request("/api/v1/workflow", workflowRecordSchema);
    },
    async updateWorkflow(patch: Record<string, unknown>) {
      return request("/api/v1/workflow", workflowRecordSchema, {
        method: "PUT",
        body: JSON.stringify(patch),
      });
    },
    async listProfiles() {
      return request("/api/v1/profiles?includeHidden=true", profileRecordListSchema);
    },
    async getBundledManifest() {
      return request("/api/v1/profiles/defaults", bundledManifestSchema);
    },
    async getProfile(id: string) {
      return request(`/api/v1/profiles/${encodeURIComponent(id)}`, profileRecordSchema);
    },
    /**
     * Replaces a record's stored profile, keeping its id, `parentId`, `createdAt`, visibility, and
     * `metadata`. Only for title, author, and notes: a change to what the machine runs would move
     * the record to a new id. There's deliberately no `metadata` key, which would replace it.
     */
    async updateProfile(id: string, profile: WorkflowProfile) {
      return request(`/api/v1/profiles/${encodeURIComponent(id)}`, profileRecordSchema, {
        method: "PUT",
        body: JSON.stringify({ profile }),
      });
    },
    /**
     * Answers 201 even when the Bridge dedups onto an existing record, which it returns unchanged,
     * so the caller has to read the response to know whether anything was written.
     */
    async createProfile(body: {
      metadata: Record<string, unknown>;
      parentId: string | null;
      profile: WorkflowProfile;
    }) {
      return request("/api/v1/profiles", profileRecordSchema, {
        method: "POST",
        body: JSON.stringify(body),
      });
    },
    async removeProfile(id: string) {
      const response = await fetch(`${origin}/api/v1/profiles/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      await ensureResponseOk(response, "Could not remove this profile");
    },
    async setProfileVisibility(id: string, visibility: "visible" | "hidden") {
      return request(`/api/v1/profiles/${encodeURIComponent(id)}/visibility`, profileRecordSchema, {
        method: "PUT",
        body: JSON.stringify({ visibility }),
      });
    },
    async listShots() {
      return request("/api/v1/shots", shotListResponseSchema);
    },
    async getLatestShot() {
      return request("/api/v1/shots/latest", latestShotResponseSchema);
    },
    async getShot(id: string) {
      return request(`/api/v1/shots/${encodeURIComponent(id)}`, shotDetailSchema);
    },
    async correctShotGrind(shot: ShotRecord, grinderSetting: string | null) {
      const { id, timestamp } = shot;
      if (!id || !timestamp || !Number.isFinite(Date.parse(timestamp))) {
        throw new BridgeClientError("Shot identity unavailable");
      }

      const path = `/api/v1/shots/${encodeURIComponent(id)}`;
      async function verify(expected: string | null) {
        const saved = await request(path, shotDetailSchema, {
          cache: "no-store",
          signal: AbortSignal.timeout(8000),
        });
        if (
          saved.id !== id ||
          saved.timestamp !== timestamp ||
          !saved.workflow?.context ||
          (saved.workflow.context.grinderSetting ?? null) !== expected
        ) {
          throw new BridgeClientError("Shot grind could not be verified");
        }
        return saved;
      }

      await verify(shot.workflow?.context?.grinderSetting ?? null);
      await request(path, shotDetailSchema, {
        method: "PUT",
        body: JSON.stringify({ workflow: { context: { grinderSetting } } }),
        signal: AbortSignal.timeout(8000),
      });
      return verify(grinderSetting);
    },
    async requestMachineState(nextState: string) {
      const parsedState = machineStateChangeSchema.parse(nextState);
      const response = await fetch(`${origin}/api/v1/machine/state/${nextState}`, {
        method: "PUT",
      });

      return parseOptionalResponse(
        response,
        machineSnapshotSchema,
        `Unable to request machine state ${parsedState}`,
      );
    },
    async tareScale() {
      const response = await fetch(`${origin}/api/v1/scale/tare`, {
        method: "PUT",
      });

      await ensureResponseOk(response, "Unable to tare scale");
    },
    async signalHeartbeat() {
      return request("/api/v1/machine/heartbeat", heartbeatResponseSchema, {
        method: "POST",
      });
    },
    async getSettings() {
      return request("/api/v1/settings", bridgeSettingsSchema);
    },
    async updateSettings(settings: {
      gatewayMode?: string | null;
      preferredMachineId?: string | null;
      preferredScaleId?: string | null;
      scalePowerMode?: string | null;
      volumeFlowMultiplier?: number | null;
      weightFlowMultiplier?: number | null;
    }) {
      const response = await fetch(`${origin}/api/v1/settings`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(settings),
      });

      await ensureResponseOk(response, "Unable to update bridge settings");
    },
    async getMachineCalibration() {
      return request("/api/v1/machine/calibration", machineCalibrationSchema);
    },
    async updateMachineCalibration(calibration: { flowMultiplier?: number | null }) {
      const response = await fetch(`${origin}/api/v1/machine/calibration`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(calibration),
      });

      await ensureResponseOk(response, "Unable to update machine calibration");
    },
    async updateMachineWaterLevels(levels: { refillLevel: number }) {
      const response = await fetch(`${origin}/api/v1/machine/waterLevels`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(levels),
      });

      await ensureResponseOk(response, "Unable to update machine water levels");
    },
    async getPresenceSettings() {
      return request("/api/v1/presence/settings", presenceSettingsSchema);
    },
    async updatePresenceSettings(patch: {
      sleepTimeoutMinutes?: number;
      userPresenceEnabled?: boolean;
    }) {
      return request("/api/v1/presence/settings", presenceSettingsSchema, {
        method: "POST",
        body: JSON.stringify(patch),
      });
    },
    async getDisplayState() {
      return request("/api/v1/display", displayStateSchema);
    },
    async setDisplayBrightness(brightness: number) {
      return request("/api/v1/display/brightness", displayStateSchema, {
        method: "PUT",
        body: JSON.stringify({ brightness }),
      });
    },
    async requestDisplayWakeLock() {
      return request("/api/v1/display/wakelock", displayStateSchema, {
        method: "POST",
      });
    },
    async releaseDisplayWakeLock() {
      return request("/api/v1/display/wakelock", displayStateSchema, {
        method: "DELETE",
      });
    },
    async getVisualizerSettings() {
      return request(
        "/api/v1/plugins/visualizer.reaplugin/settings",
        visualizerPluginSettingsSchema,
      );
    },
    async updateVisualizerSettings(settings: {
      Username?: string | null;
      Password?: string | null;
      AutoUpload?: boolean;
      LengthThreshold?: number | null;
    }) {
      return request(
        "/api/v1/plugins/visualizer.reaplugin/settings",
        visualizerPluginSettingsSchema,
        {
          method: "POST",
          body: JSON.stringify(settings),
        },
      );
    },
    async verifyVisualizerCredentials(credentials: { username: string; password: string }) {
      return request(
        "/api/v1/plugins/visualizer.reaplugin/verifyCredentials",
        visualizerCredentialCheckSchema,
        {
          method: "POST",
          body: JSON.stringify(credentials),
        },
      );
    },
    async importVisualizerProfile(shareCode: string) {
      return request("/api/v1/plugins/visualizer.reaplugin/import", visualizerImportResultSchema, {
        method: "POST",
        body: JSON.stringify({ shareCode }),
      });
    },
    createMachineSnapshotSocket() {
      return new WebSocket(`${toWebSocketUrl(origin)}/ws/v1/machine/snapshot`);
    },
    createScaleSnapshotSocket() {
      return new WebSocket(`${toWebSocketUrl(origin)}/ws/v1/scale/snapshot`);
    },
    createDevicesSocket() {
      return new WebSocket(`${toWebSocketUrl(origin)}/ws/v1/devices`);
    },
    createTimeToReadySocket() {
      return new WebSocket(
        `${toWebSocketUrl(origin)}/ws/v1/plugins/time-to-ready.reaplugin/timeToReady`,
      );
    },
    createMachineWaterLevelsSocket() {
      return new WebSocket(`${toWebSocketUrl(origin)}/ws/v1/machine/waterLevels`);
    },
    createDisplaySocket() {
      return new WebSocket(`${toWebSocketUrl(origin)}/ws/v1/display`);
    },
  };
}
