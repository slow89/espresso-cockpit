import { createHash } from "node:crypto";
import http from "node:http";
import { URL } from "node:url";

import { z } from "zod";
import { WebSocketServer, type WebSocket } from "ws";

import { activationSchema } from "../../src/lib/bags";
import { shotBagChange } from "../../src/lib/shot-bags";
import { isVisualizerEnabled } from "../../src/lib/visualizer";
import { FakeBagBridge } from "./bags";
import { ShotMatches } from "./shot-matches";
import { fixtureFile } from "./shot-fixture";
import { ShotVisualizer, modeSchema } from "./shot-visualizer";
import {
  machineStateChangeSchema,
  profileRecordSchema,
  type MachineStateChange,
  type ProfileRecord,
} from "../../src/rest/types";
import {
  defaultGatewayScenarioId,
  gatewayScenarios,
  type GatewayRouteFault,
  type GatewayScenario,
  type GatewayScenarioId,
  type GatewayScenarioState,
  type GatewayStreamChannel,
} from "./scenarios";

interface GatewayRuntimeState {
  activeFaults: GatewayRouteFault[];
  lastCheckpoint: string | null;
  scenarioId: GatewayScenarioId;
  state: GatewayScenarioState;
  stepIndex: number;
}

const channelClients: Record<GatewayStreamChannel, Set<WebSocket>> = {
  devices: new Set(),
  display: new Set(),
  machine: new Set(),
  shotState: new Set(),
  scale: new Set(),
  timeToReady: new Set(),
  water: new Set(),
};

const runtime = createScenarioRuntime(defaultGatewayScenarioId);
const directory = getFlagValue("--shot-fixture") ?? undefined;
const uploadEligibility = z.object({
  AutoUpload: z.boolean(),
  LengthThreshold: z.number().nonnegative().nullable(),
  hasUsername: z.boolean(),
  hasPassword: z.boolean(),
});
const store = directory
  ? fixtureFile<{
      eligibility: z.infer<typeof uploadEligibility>;
      shots: GatewayScenarioState["shots"];
      shotDetails: GatewayScenarioState["shotDetails"];
      bags: ReturnType<FakeBagBridge["recordsForRestart"]>;
      matches: ReturnType<ShotMatches["records"]>;
    }>(directory, "bridge")
  : undefined;
const saved = store?.read();
if (saved) {
  const eligibility = uploadEligibility.safeParse(saved.eligibility).data;
  const settings = runtime.state.visualizerSettings;
  settings.AutoUpload = eligibility?.AutoUpload ?? false;
  settings.LengthThreshold = eligibility?.LengthThreshold ?? null;
  if (!eligibility?.hasUsername) settings.Username = "";
  if (!eligibility?.hasPassword) settings.Password = "";
  runtime.state.shots = saved.shots;
  runtime.state.shotDetails = saved.shotDetails;
}
let bags = new FakeBagBridge(saved?.bags);
const visualizer = new ShotVisualizer(directory);
const createMatches = (records?: ReturnType<ShotMatches["records"]>) =>
  new ShotMatches((id) => bags.recordAssignment(id), visualizer, store && checkpoint, records);
let matches = createMatches(saved?.matches);

function checkpoint() {
  if (!store) return;
  const { AutoUpload, LengthThreshold, Username, Password } = runtime.state.visualizerSettings;
  store.write({
    eligibility: {
      AutoUpload: AutoUpload === true,
      LengthThreshold: LengthThreshold ?? null,
      hasUsername: Boolean(Username?.trim()),
      hasPassword: Boolean(Password?.trim()),
    },
    shots: runtime.state.shots,
    shotDetails: runtime.state.shotDetails,
    bags: bags.recordsForRestart(),
    matches: matches.records(),
  });
}

const gatewayPort = Number(getFlagValue("--port") ?? "18080");
const gatewayHost = getFlagValue("--host") ?? "127.0.0.1";
let shotSimulationInterval: ReturnType<typeof setInterval> | null = null;
let shotSimulationStartedAtMs = 0;

const server = http.createServer((request, response) => {
  void handleRequest(request, response).catch((error) => {
    console.error("[fake-gateway] request failed", error);
    sendJson(response, 500, {
      error: error instanceof Error ? error.message : "Unexpected fake gateway error",
    });
  });
});

const webSocketServer = new WebSocketServer({
  noServer: true,
});

server.on("upgrade", (request, socket, head) => {
  const url = new URL(request.url ?? "/", `http://${gatewayHost}:${gatewayPort}`);
  const channel = getWebSocketChannel(url.pathname);

  if (!channel) {
    socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
    socket.destroy();
    return;
  }

  webSocketServer.handleUpgrade(request, socket, head, (websocket: WebSocket) => {
    channelClients[channel].add(websocket);
    if (channel === "devices") {
      websocket.on("message", (message) => {
        handleDevicesCommand(message.toString(), websocket);
      });
    }
    if (channel === "display") {
      websocket.on("message", (message) => {
        handleDisplayCommand(message.toString(), websocket);
      });
    }
    websocket.on("close", () => {
      channelClients[channel].delete(websocket);
    });
    sendCurrentChannelState(channel, websocket);
  });
});

if (!directory || !process.argv.includes("--pause-sync"))
  setInterval(() => {
    if (!matches.offline && isVisualizerEnabled(runtime.state.visualizerSettings))
      matches.sync(bags.read(false));
  }, 500).unref();

server.listen(gatewayPort, gatewayHost, () => {
  const address = server.address();
  if (address && typeof address !== "string")
    console.log(`[fake-gateway] listening on http://${gatewayHost}:${address.port}`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    for (const channel of Object.keys(channelClients) as GatewayStreamChannel[]) {
      closeChannelSockets(channel);
    }

    webSocketServer.close(() => {
      server.close(() => {
        process.exit(0);
      });
    });
  });
}

async function handleRequest(request: http.IncomingMessage, response: http.ServerResponse) {
  const method = normalizeMethod(request.method);
  const url = new URL(request.url ?? "/", `http://${gatewayHost}:${gatewayPort}`);
  const path = url.pathname;

  if (method === "GET" && path === "/") {
    sendJson(response, 200, {
      ok: true,
      scenarioId: runtime.scenarioId,
    });
    return;
  }

  if (request.method === "OPTIONS") {
    response.writeHead(204, corsHeaders());
    response.end();
    return;
  }

  const fault = takeRouteFault(method, path);

  if (fault) {
    if (fault.delayMs) {
      await delay(fault.delayMs);
    }

    sendJson(response, fault.status, fault.body);
    return;
  }

  if (path.startsWith("/__control/bag-images/") && method === "GET") {
    const bytes = bags.readImage(path.split("/").at(-1)!, Number(url.searchParams.get("expires")));
    response.writeHead(bytes ? 200 : 404, {
      ...corsHeaders(),
      "Content-Type": "image/jpeg",
      "Cache-Control": "no-store",
    });
    response.end(bytes);
    return;
  }
  if (path === "/__control/label-scan" && method === "POST") {
    const input = await readJsonBody(request);
    if (
      typeof input?.image !== "string" ||
      !input.image.startsWith("data:image/jpeg;base64,") ||
      typeof input.instructions !== "string"
    ) {
      sendJson(response, 200, { error: "Unsupported image" });
      return;
    }
    const front = {
      roaster: "Cedar Hill",
      name: "Mistral",
      variety: "Bourbon",
      uncertain: ["variety"],
      country: "Colombia",
      date: { kind: "best_before", value: "2027-05-01" },
    };
    const back = {
      variety: "Caturra",
      processing: "Washed",
      region: "Cauca",
      tasting_notes: "Apricot, honey",
      date: { kind: "roasted_on", value: "2026-11-04" },
    };
    sendJson(response, 200, input.instructions.startsWith("Read the back") ? back : front);
    return;
  }
  if (path === "/__control/manual-bags" && method === "POST") {
    const draft = await readJsonBody(request);
    sendJson(
      response,
      200,
      bags.saveBag(draft, runtime.state.machineSnapshot.state.state === "espresso"),
    );
    return;
  }
  if (path.startsWith("/__control/manual-bags/") && method === "GET") {
    sendJson(
      response,
      200,
      bags.readBag(
        path.split("/").at(-1)!,
        runtime.state.machineSnapshot.state.state === "espresso",
      ),
    );
    return;
  }
  if (path === "/__control/roasters") {
    if (method === "POST") {
      const config = (await readJsonBody(request)) as { failNextBag?: boolean; fields?: string[] };
      if (config.failNextBag !== undefined) bags.library.failNextBag = config.failNextBag;
      if (config.fields) bags.library.fields = config.fields;
    }
    sendJson(response, 200, bags.library.roasters);
    return;
  }
  if (path === "/__control/bags" && method === "GET") {
    sendJson(response, 200, bags.read(runtime.state.machineSnapshot.state.state === "espresso"));
    return;
  }
  if (path === "/__control/bags" && method === "POST") {
    const input = activationSchema.parse(await readJsonBody(request));
    const accepted = bags.activate(input, runtime.state.machineSnapshot.state.state === "espresso");
    if (accepted) checkpoint();
    sendJson(response, 200, { accepted });
    return;
  }
  if (path === "/__control/bag-records") {
    if (method === "POST") {
      bags.configure((await readJsonBody(request)) ?? {});
      checkpoint();
    }
    sendJson(response, 200, bags.inspect());
    return;
  }

  if (path === "/__control/shot-bags") {
    if (method === "POST") {
      const command = shotBagChange.safeParse(await readJsonBody(request));
      const accepted =
        command.success &&
        isVisualizerEnabled(runtime.state.visualizerSettings) &&
        matches.change(command.data, bags.read(false));
      checkpoint();
      sendJson(response, 200, { accepted });
    } else sendJson(response, 200, matches.views(bags.read(false)));
    return;
  }

  if (path === "/__control/shot-matches") {
    if (method === "POST") {
      const body = await readJsonBody(request);
      if (body?.holdSave === true) matches.holdSave = true;
      if (body?.holdSave === false) matches.release();
      if (body?.edit) {
        const { visualizerId, bagId } = z
          .object({ visualizerId: z.uuid(), bagId: z.uuid() })
          .parse(body.edit);
        matches.visualizer.edit(visualizerId, bagId, bags.read(false));
      }
      if (body?.mode) matches.visualizer.mode = modeSchema.parse(body.mode);
      if (typeof body?.offline === "boolean") matches.offline = body.offline;
      if (body?.restart === true) matches = matches.restart();
      if (isVisualizerEnabled(runtime.state.visualizerSettings)) {
        const library = bags.read(false);
        if (body?.event) matches.receive(body.event, library);
        if (body?.replayResponse) matches.replayResponse(library);
      }
      checkpoint();
    }
    sendJson(response, 200, matches.inspect());
    return;
  }

  if (method === "GET" && path === "/__control/state") {
    sendJson(response, 200, {
      activeFaults: runtime.activeFaults,
      checkpoints: gatewayScenarios[runtime.scenarioId].expectedCheckpoints,
      lastCheckpoint: runtime.lastCheckpoint,
      scenarioId: runtime.scenarioId,
      stepIndex: runtime.stepIndex,
    });
    return;
  }

  if (method === "POST" && path === "/__control/reset") {
    stopShotSimulation();
    loadScenario(defaultGatewayScenarioId);
    sendJson(response, 200, summarizeRuntime());
    return;
  }

  if (method === "POST" && path === "/__control/load-scenario") {
    const body = await readJsonBody(request);
    const nextScenarioId = body?.scenarioId;

    if (!isScenarioId(nextScenarioId)) {
      sendJson(response, 400, {
        error: `Unknown scenario ${String(nextScenarioId)}`,
      });
      return;
    }

    stopShotSimulation();
    loadScenario(nextScenarioId);
    sendJson(response, 200, summarizeRuntime());
    return;
  }

  if (method === "POST" && path === "/__control/fail-next") {
    const body = await readJsonBody(request);
    const fault: GatewayRouteFault = {
      body: body?.body ?? { error: "Injected failure" },
      method: normalizeMethod(String(body?.method ?? "GET")),
      once: true,
      path: String(body?.path ?? ""),
      status: Number(body?.status ?? 500),
    };

    runtime.activeFaults.unshift(fault);
    sendJson(response, 200, { activeFaults: runtime.activeFaults });
    return;
  }

  if (method === "POST" && path === "/__control/advance-step") {
    const scenario = gatewayScenarios[runtime.scenarioId];
    const nextStep = scenario.steps[runtime.stepIndex];

    if (!nextStep) {
      sendJson(response, 409, {
        error: "No remaining steps",
      });
      return;
    }

    applyStep(nextStep);
    runtime.stepIndex += 1;
    runtime.lastCheckpoint = nextStep.checkpoint ?? runtime.lastCheckpoint;
    sendJson(response, 200, {
      checkpoint: runtime.lastCheckpoint,
      label: nextStep.label,
      remainingSteps: scenario.steps.length - runtime.stepIndex,
      scenarioId: runtime.scenarioId,
    });
    return;
  }

  if (method === "GET" && path === "/api/v1/machine/state") {
    sendJson(response, 200, runtime.state.machineSnapshot);
    return;
  }

  if (method === "PUT" && path.startsWith("/api/v1/machine/state/")) {
    const nextState = machineStateChangeSchema.parse(
      decodeURIComponent(path.split("/").at(-1) ?? "idle"),
    );
    applyRequestedMachineState(nextState);
    broadcastState(["machine", "scale", "timeToReady"]);
    sendJson(response, 200, runtime.state.machineSnapshot);
    return;
  }

  if (method === "GET" && path === "/api/v1/workflow") {
    sendJson(response, 200, runtime.state.workflow);
    return;
  }

  if (method === "PUT" && path === "/api/v1/workflow") {
    const patch = await readJsonBody(request);
    runtime.state.workflow = mergeRecord(runtime.state.workflow, patch);
    sendJson(response, 200, runtime.state.workflow);
    return;
  }

  if (method === "GET" && path === "/api/v1/info") {
    sendJson(response, 200, runtime.state.bridgeInfo);
    return;
  }

  if (method === "GET" && path === "/api/v1/profiles") {
    const includeHidden = url.searchParams.get("includeHidden") === "true";

    sendJson(
      response,
      200,
      includeHidden
        ? runtime.state.profiles
        : runtime.state.profiles.filter((entry) => entry.visibility === "visible"),
    );
    return;
  }

  if (method === "GET" && path === "/api/v1/profiles/defaults") {
    sendJson(response, 200, runtime.state.bundledManifest);
    return;
  }

  if (method === "POST" && path === "/api/v1/profiles") {
    const result = createProfileRecord(await readJsonBody(request));

    sendJson(response, result.status, result.body);
    return;
  }

  if (method === "PUT" && /^\/api\/v1\/profiles\/[^/]+\/visibility$/.test(path)) {
    const result = setProfileVisibility(
      decodeURIComponent(path.split("/").at(-2) ?? ""),
      await readJsonBody(request),
    );

    sendJson(response, result.status, result.body);
    return;
  }

  if (method === "PUT" && /^\/api\/v1\/profiles\/[^/]+$/.test(path)) {
    const result = updateProfileRecord(
      decodeURIComponent(path.split("/").at(-1) ?? ""),
      await readJsonBody(request),
    );

    sendJson(response, result.status, result.body);
    return;
  }

  if (method === "DELETE" && /^\/api\/v1\/profiles\/[^/]+$/.test(path)) {
    const id = decodeURIComponent(path.split("/").at(-1) ?? "");
    const record = runtime.state.profiles.find((entry) => entry.id === id);
    if (!record) {
      sendJson(response, 404, { error: "Not found", message: `Profile not found: ${id}` });
      return;
    }

    setProfileVisibility(id, { visibility: record.isDefault ? "hidden" : "deleted" });
    sendJson(response, 200, { success: true, message: "Profile deleted", id });
    return;
  }

  if (method === "GET" && path.startsWith("/api/v1/profiles/")) {
    const profileId = decodeURIComponent(path.split("/").at(-1) ?? "");
    const profile = runtime.state.profiles.find((entry) => entry.id === profileId);

    if (!profile) {
      sendJson(response, 404, {
        error: `Unknown profile ${profileId}`,
      });
      return;
    }

    sendJson(response, 200, profile);
    return;
  }

  if (method === "GET" && path === "/api/v1/devices") {
    sendJson(response, 200, runtime.state.devices);
    return;
  }

  if (method === "GET" && path === "/api/v1/devices/scan") {
    const shouldConnect = url.searchParams.get("connect") !== "false";
    const candidateScale = runtime.state.devices.find(
      (device) => device.type === "scale" && device.state !== "connected",
    );

    if (shouldConnect && candidateScale) {
      candidateScale.state = "connected";
      runtime.state.bridgeSettings = {
        ...runtime.state.bridgeSettings,
        preferredScaleId: candidateScale.id,
      };
      runtime.state.scaleSnapshot ??= {
        batteryLevel: 79,
        timerValue: 0,
        timestamp: new Date().toISOString(),
        weight: 0,
        weightFlow: 0,
      };
      broadcastState(["devices", "scale"]);
      sendJson(response, 200, runtime.state.devices);
      return;
    }

    broadcastState(["devices"]);
    sendJson(response, 200, runtime.state.devices);
    return;
  }

  if (method === "PUT" && path === "/api/v1/devices/connect") {
    const body = await readJsonBody(request);
    const deviceId = body?.deviceId as string | undefined;
    const device = runtime.state.devices.find((entry) => entry.id === deviceId);

    if (!device) {
      sendJson(response, 404, {
        error: `Unknown device ${String(deviceId)}`,
      });
      return;
    }

    device.state = "connected";

    if (device.type === "scale") {
      runtime.state.bridgeSettings = {
        ...runtime.state.bridgeSettings,
        preferredScaleId: device.id,
      };
      runtime.state.scaleSnapshot ??= {
        batteryLevel: 80,
        timerValue: 0,
        timestamp: new Date().toISOString(),
        weight: 0,
        weightFlow: 0,
      };
      broadcastState(["devices", "scale"]);
      response.writeHead(204, corsHeaders());
      response.end();
      return;
    }

    broadcastState(["devices"]);
    response.writeHead(204, corsHeaders());
    response.end();
    return;
  }

  if (method === "PUT" && path === "/api/v1/devices/disconnect") {
    const body = await readJsonBody(request);
    const deviceId = body?.deviceId as string | undefined;
    const device = runtime.state.devices.find((entry) => entry.id === deviceId);

    if (!device) {
      sendJson(response, 404, {
        error: `Unknown device ${String(deviceId)}`,
      });
      return;
    }

    device.state = "disconnected";

    if (device.type === "scale") {
      runtime.state.scaleSnapshot = null;
      broadcastState(["scale"]);
    }

    broadcastState(["devices"]);
    response.writeHead(204, corsHeaders());
    response.end();
    return;
  }

  if (method === "GET" && path === "/api/v1/shots") {
    sendJson(response, 200, matches.history(runtime.state.shots, bags.read(false)));
    return;
  }

  if (method === "GET" && path === "/api/v1/shots/latest") {
    sendJson(response, 200, runtime.state.shots.items[0] ?? null);
    return;
  }

  if (method === "GET" && path.startsWith("/api/v1/shots/")) {
    const shotId = decodeURIComponent(path.split("/").at(-1) ?? "");
    const shotDetail = runtime.state.shotDetails[shotId];

    if (!shotDetail) {
      sendJson(response, 404, {
        error: `Unknown shot ${shotId}`,
      });
      return;
    }

    sendJson(response, 200, shotDetail);
    return;
  }

  if (method === "POST" && path === "/api/v1/machine/heartbeat") {
    sendJson(response, 200, {
      timeout: 1800,
    });
    return;
  }

  if (method === "GET" && path === "/api/v1/settings") {
    sendJson(response, 200, runtime.state.bridgeSettings);
    return;
  }

  if (method === "POST" && path === "/api/v1/settings") {
    const body = await readJsonBody(request);
    runtime.state.bridgeSettings = mergeRecord(runtime.state.bridgeSettings, body);
    sendJson(response, 200, runtime.state.bridgeSettings);
    return;
  }

  if (method === "GET" && path === "/api/v1/machine/calibration") {
    sendJson(response, 200, runtime.state.machineCalibration);
    return;
  }

  if (method === "POST" && path === "/api/v1/machine/calibration") {
    const body = await readJsonBody(request);
    runtime.state.machineCalibration = mergeRecord(runtime.state.machineCalibration, body);
    sendJson(response, 200, runtime.state.machineCalibration);
    return;
  }

  if (method === "GET" && path === "/api/v1/presence/settings") {
    sendJson(response, 200, runtime.state.presenceSettings);
    return;
  }

  if (method === "POST" && path === "/api/v1/presence/settings") {
    const body = await readJsonBody(request);
    runtime.state.presenceSettings = mergeRecord(runtime.state.presenceSettings, body);
    sendJson(response, 200, runtime.state.presenceSettings);
    return;
  }

  if (method === "POST" && path === "/api/v1/machine/waterLevels") {
    const body = await readJsonBody(request);

    runtime.state.waterLevels = {
      ...runtime.state.waterLevels,
      ...(typeof body === "object" && body ? body : {}),
    };
    broadcastChannel("water");
    sendJson(response, 200, runtime.state.waterLevels);
    return;
  }

  if (method === "GET" && path === "/api/v1/display") {
    sendJson(response, 200, runtime.state.displayState);
    return;
  }

  if (method === "PUT" && path === "/api/v1/display/brightness") {
    const body = await readJsonBody(request);
    const brightness = Number(body?.brightness ?? runtime.state.displayState.requestedBrightness);

    updateDisplayBrightness(brightness);
    broadcastState(["display"]);
    sendJson(response, 200, runtime.state.displayState);
    return;
  }

  if (method === "POST" && path === "/api/v1/display/wakelock") {
    updateWakeLockOverride(true);
    broadcastState(["display"]);
    sendJson(response, 200, runtime.state.displayState);
    return;
  }

  if (method === "DELETE" && path === "/api/v1/display/wakelock") {
    updateWakeLockOverride(false);
    broadcastState(["display"]);
    sendJson(response, 200, runtime.state.displayState);
    return;
  }

  if (method === "GET" && path === "/api/v1/plugins/visualizer.reaplugin/settings") {
    sendJson(response, 200, runtime.state.visualizerSettings);
    return;
  }

  if (method === "POST" && path === "/api/v1/plugins/visualizer.reaplugin/settings") {
    const body = await readJsonBody(request);
    runtime.state.visualizerSettings = mergeRecord(runtime.state.visualizerSettings, body);
    checkpoint();
    sendJson(response, 200, runtime.state.visualizerSettings);
    return;
  }

  if (method === "POST" && path === "/api/v1/plugins/visualizer.reaplugin/verifyCredentials") {
    const body = await readJsonBody(request);
    const username = String(body?.username ?? "").trim();
    const password = String(body?.password ?? "").trim();
    sendJson(response, 200, {
      valid: Boolean(username && password && password !== "bad"),
    });
    return;
  }

  if (method === "POST" && path === "/api/v1/plugins/visualizer.reaplugin/import") {
    const body = await readJsonBody(request);
    const shareCode = String(body?.shareCode ?? "")
      .trim()
      .toUpperCase();
    const profile = runtime.state.visualizerProfiles?.[shareCode] ?? {
      author: "Visualizer",
      beverage_type: "espresso",
      notes: "Imported from Visualizer.",
      steps: [
        { flow: 0, pressure: 0, seconds: 0, temperature: 92 },
        { flow: 3.2, name: `Pour ${shareCode}`, pressure: 7.8, seconds: 10, temperature: 93 },
      ],
      title: `Imported ${shareCode}`,
      version: "2",
    };
    const result = createProfileRecord({
      metadata: { comment: `Imported from Visualizer share code ${shareCode}` },
      profile,
    });
    if (!("id" in result.body)) {
      sendJson(response, result.status, result.body);
      return;
    }

    sendJson(response, 200, {
      profileId: result.body.id,
      profileTitle: profile.title,
      success: true,
      workflowResult: result.body,
    });
    return;
  }

  sendJson(response, 404, {
    error: `Unhandled fake gateway route: ${method} ${path}`,
  });
}

/**
 * The Bridge's `PUT /api/v1/profiles/{id}`: a full replace of the stored profile, keeping the id,
 * `parentId`, `createdAt`, visibility, and `metadata` unless the body carries a `metadata` key.
 * Bundled records refuse any body with a `profile`. A change to what the machine runs would move
 * the record to a new id, which the Skin must never ask for, so the fake fails loudly instead.
 */
function updateProfileRecord(id: string, body: Record<string, unknown> | null) {
  const existing = runtime.state.profiles.find((entry) => entry.id === id);
  const invalid = (message: string) => ({
    body: { error: "Invalid request", message: `Invalid argument(s): ${message}` },
    status: 400,
  });

  if (!existing) {
    return invalid(`Profile not found: ${id}`);
  }

  const hasProfile = body != null && "profile" in body;

  if (hasProfile && existing.isDefault) {
    return invalid("Cannot modify default profile content");
  }

  const profile = hasProfile ? profileRecordSchema.shape.profile.parse(body.profile) : null;

  if (profile && executionFingerprint(profile) !== executionFingerprint(existing.profile)) {
    return {
      body: {
        error: "Not modelled",
        message: "The fake Bridge doesn't model a PUT that changes what the machine runs.",
      },
      status: 500,
    };
  }

  const updated: ProfileRecord = {
    ...existing,
    ...(profile ? { profile } : {}),
    ...(body != null && "metadata" in body
      ? { metadata: (body.metadata as ProfileRecord["metadata"]) ?? null }
      : {}),
    updatedAt: new Date().toISOString(),
  };

  runtime.state.profiles = runtime.state.profiles.map((entry) =>
    entry.id === id ? updated : entry,
  );

  return { body: updated, status: 200 };
}

/**
 * The Bridge's `POST /api/v1/profiles`. Ids hash what the machine runs, Step names included, so
 * content that's already stored returns that record unchanged with a 201, even a hidden, deleted,
 * or Bundled one. The new title, `parentId`, and `metadata` are ignored then. Seeded records keep
 * readable ids, so a dedup compares content rather than ids.
 */
function createProfileRecord(body: Record<string, unknown> | null) {
  const invalid = (message: string) => ({
    body: { error: "Invalid request", message: `Invalid argument(s): ${message}` },
    status: 400,
  });

  if (body == null || !("profile" in body)) {
    return {
      body: { error: "Missing required field", message: 'Request must contain "profile" field' },
      status: 400,
    };
  }

  const profile = profileRecordSchema.shape.profile.parse(body.profile);
  const parentId = typeof body.parentId === "string" ? body.parentId : null;

  if (parentId && !runtime.state.profiles.some((entry) => entry.id === parentId)) {
    return invalid(`Parent profile not found: ${parentId}`);
  }

  const id = hashProfileId(profile);
  const existing = runtime.state.profiles.find(
    (entry) => entry.id === id || hashProfileId(entry.profile) === id,
  );

  if (existing) {
    return { body: existing, status: 201 };
  }

  const now = new Date().toISOString();
  const created: ProfileRecord = {
    createdAt: now,
    id,
    isDefault: false,
    metadata: (body.metadata as ProfileRecord["metadata"]) ?? null,
    parentId,
    profile,
    updatedAt: now,
    visibility: "visible",
  };

  runtime.state.profiles = [...runtime.state.profiles, created];

  return { body: created, status: 201 };
}

/** The Bridge's `PUT /api/v1/profiles/{id}/visibility`. It bumps `updatedAt`. */
function setProfileVisibility(id: string, body: Record<string, unknown> | null) {
  const existing = runtime.state.profiles.find((entry) => entry.id === id);
  const visibility = String(body?.visibility ?? "").toLowerCase();
  const invalid = (message: string) => ({
    body: { error: "Invalid request", message: `Invalid argument(s): ${message}` },
    status: 400,
  });

  if (!body || !("visibility" in body)) {
    return {
      body: { error: "Missing required field", message: 'Request must contain "visibility" field' },
      status: 400,
    };
  }

  if (!existing) {
    return invalid(`Profile not found: ${id}`);
  }

  if (visibility !== "visible" && visibility !== "hidden" && visibility !== "deleted") {
    return invalid(`Invalid visibility: ${visibility}`);
  }

  if (visibility === "deleted" && existing.isDefault) {
    return invalid("Cannot delete default profiles");
  }

  const updated: ProfileRecord = {
    ...existing,
    updatedAt: new Date().toISOString(),
    visibility,
  };

  runtime.state.profiles = runtime.state.profiles.map((entry) =>
    entry.id === id ? updated : entry,
  );

  return { body: updated, status: 200 };
}

/**
 * `profile:` and 20 hex digits of a SHA-256 over what the machine runs, as the Bridge does. It
 * doesn't match the real Bridge's hash, which the Skin never computes anyway.
 */
function hashProfileId(profile: ProfileRecord["profile"]) {
  const hashed = {
    beverage_type: profile.beverage_type,
    steps: profile.steps,
    tank_temperature: profile.tank_temperature,
    target_volume: profile.target_volume,
    target_volume_count_start: profile.target_volume_count_start,
    target_weight: profile.target_weight,
    version: profile.version,
  };

  return `profile:${createHash("sha256").update(canonicalJson(hashed)).digest("hex").slice(0, 20)}`;
}

/** Sorted keys, with nulls dropped: the Bridge writes `exit: null` where a record may have none. */
function canonicalJson(value: unknown) {
  return JSON.stringify(value, (_key, entry: unknown) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      return entry;
    }

    return Object.fromEntries(
      Object.entries(entry)
        .filter(([, child]) => child != null)
        .sort(([left], [right]) => (left < right ? -1 : 1)),
    );
  });
}

/** Everything the Bridge stores for a profile apart from its title, author, and notes. */
function executionFingerprint(profile: ProfileRecord["profile"]) {
  const { author: _author, notes: _notes, title: _title, ...execution } = profile;

  return JSON.stringify(execution, (_key, value: unknown) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([left], [right]) => (left < right ? -1 : 1)))
      : value,
  );
}

function applyStep(step: GatewayScenario["steps"][number]) {
  if (step.state) {
    if (
      step.state.machineSnapshot?.state?.state === "espresso" &&
      runtime.state.machineSnapshot.state.state !== "espresso"
    )
      bags.startShot();
    runtime.state = mergeRuntimeState(runtime.state, step.state);
    if (step.state.visualizerSettings) checkpoint();
  }

  if (step.malformed?.machine) {
    broadcastRaw("machine", step.malformed.machine);
  }

  if (step.malformed?.scale) {
    broadcastRaw("scale", step.malformed.scale);
  }

  if (step.malformed?.water) {
    broadcastRaw("water", step.malformed.water);
  }

  if (step.malformed?.display) {
    broadcastRaw("display", step.malformed.display);
  }

  const changedChannels = getChangedChannels(step.state);

  if (changedChannels.length) {
    broadcastState(changedChannels);
  }

  for (const channel of step.close ?? []) {
    closeChannelSockets(channel);
  }
}

function getChangedChannels(
  patch: GatewayScenario["steps"][number]["state"],
): GatewayStreamChannel[] {
  if (!patch) {
    return [];
  }

  const channels: GatewayStreamChannel[] = [];

  if (patch.machineSnapshot) {
    channels.push("machine");
    channels.push("timeToReady");
  }

  if (patch.scaleSnapshot !== undefined) {
    channels.push("scale");
  }

  if (patch.waterLevels) {
    channels.push("water");
  }

  if (patch.displayState) {
    channels.push("display");
  }

  if (patch.devices) {
    channels.push("devices");
  }

  return channels;
}

function broadcastState(channels: GatewayStreamChannel[]) {
  for (const channel of channels) {
    broadcastChannel(channel);
  }
}

function broadcastChannel(channel: GatewayStreamChannel) {
  if (channel === "scale") {
    broadcastScaleChannel();
    return;
  }

  const payload = getChannelPayload(channel);

  if (payload == null) {
    return;
  }

  for (const websocket of channelClients[channel]) {
    if (websocket.readyState === websocket.OPEN) {
      websocket.send(JSON.stringify(payload));
    }
  }
}

function broadcastScaleChannel() {
  for (const websocket of channelClients.scale) {
    sendScaleChannelState(websocket);
  }
}

function broadcastRaw(channel: GatewayStreamChannel, payload: unknown) {
  for (const websocket of channelClients[channel]) {
    if (websocket.readyState === websocket.OPEN) {
      websocket.send(JSON.stringify(payload));
    }
  }
}

function closeChannelSockets(channel: GatewayStreamChannel) {
  for (const websocket of channelClients[channel]) {
    websocket.close();
  }
  channelClients[channel].clear();
}

function sendCurrentChannelState(channel: GatewayStreamChannel, websocket: WebSocket) {
  if (channel === "scale") {
    sendScaleChannelState(websocket);
    return;
  }

  const payload = getChannelPayload(channel);

  if (payload == null || websocket.readyState !== websocket.OPEN) {
    return;
  }

  websocket.send(JSON.stringify(payload));
}

function sendScaleChannelState(websocket: WebSocket) {
  if (websocket.readyState !== websocket.OPEN) {
    return;
  }

  websocket.send(
    JSON.stringify({
      status: runtime.state.scaleSnapshot == null ? "disconnected" : "connected",
    }),
  );

  if (runtime.state.scaleSnapshot != null) {
    websocket.send(JSON.stringify(runtime.state.scaleSnapshot));
  }
}

function getChannelPayload(channel: GatewayStreamChannel) {
  const fault = getStreamFault(channel);

  if (fault) {
    return fault.body;
  }

  if (channel === "shotState") return null;

  if (channel === "display") {
    return runtime.state.displayState;
  }

  if (channel === "devices") {
    return buildDevicesPayload();
  }

  if (channel === "machine") {
    return { ...runtime.state.machineSnapshot, extractionId: matches.extractionId };
  }

  if (channel === "scale") {
    return runtime.state.scaleSnapshot;
  }

  if (channel === "timeToReady") {
    return buildTimeToReadyPayload(runtime.state.machineSnapshot);
  }

  return runtime.state.waterLevels;
}

function getStreamFault(channel: GatewayStreamChannel) {
  const path = getStreamRestStatePath(channel);

  if (!path) {
    return null;
  }

  const match = findRouteFault("GET", path);
  const fault = match?.fault ?? null;

  if (!fault || fault.status < 400) {
    return null;
  }

  return fault;
}

function getStreamRestStatePath(channel: GatewayStreamChannel) {
  if (channel === "devices") {
    return "/api/v1/devices";
  }

  if (channel === "display") {
    return "/api/v1/display";
  }

  if (channel === "machine") {
    return "/api/v1/machine/state";
  }

  return null;
}

function createScenarioRuntime(scenarioId: GatewayScenarioId): GatewayRuntimeState {
  const scenario = gatewayScenarios[scenarioId];

  return {
    activeFaults: structuredClone(scenario.faults),
    lastCheckpoint: scenario.expectedCheckpoints[0] ?? null,
    scenarioId,
    state: structuredClone(scenario.state),
    stepIndex: 0,
  };
}

function loadScenario(scenarioId: GatewayScenarioId) {
  const nextRuntime = createScenarioRuntime(scenarioId);

  runtime.activeFaults = nextRuntime.activeFaults;
  runtime.lastCheckpoint = nextRuntime.lastCheckpoint;
  runtime.scenarioId = nextRuntime.scenarioId;
  runtime.state = nextRuntime.state;
  runtime.stepIndex = nextRuntime.stepIndex;
  visualizer.reset();
  matches = createMatches();
  bags = new FakeBagBridge();
  checkpoint();
  broadcastState(["devices", "display", "machine", "scale", "timeToReady", "water"]);
}

function applyRequestedMachineState(nextState: MachineStateChange) {
  if (nextState === "espresso") {
    if (shotSimulationInterval) return;
    bags.startShot();
    matches.start(bags.read(true));
    startShotSimulation();
    return;
  }

  matches.save(runtime.state);
  stopShotSimulation();
  runtime.state.machineSnapshot = {
    ...runtime.state.machineSnapshot,
    flow: 0,
    pressure: 0,
    profileFrame: 0,
    state: {
      state: nextState,
      substate: nextState === "sleeping" ? "idle" : "ready",
    },
    targetFlow: 0,
    targetPressure: 0,
    timestamp: getNextSnapshotTimestamp(runtime.state.machineSnapshot.timestamp),
  };

  runtime.state.scaleSnapshot = runtime.state.scaleSnapshot
    ? {
        ...runtime.state.scaleSnapshot,
        timerValue: 0,
        weightFlow: 0,
      }
    : null;
}

function startShotSimulation() {
  stopShotSimulation();
  shotSimulationStartedAtMs = Date.now();
  applyShotSimulationTick(0);

  shotSimulationInterval = setInterval(() => {
    const elapsedSeconds = (Date.now() - shotSimulationStartedAtMs) / 1000;

    if (elapsedSeconds >= 30) {
      finishShotSimulation(30);
      return;
    }

    applyShotSimulationTick(elapsedSeconds);
    broadcastState(["machine", "scale", "timeToReady"]);
  }, 500);
}

function stopShotSimulation() {
  if (shotSimulationInterval == null) {
    return;
  }

  clearInterval(shotSimulationInterval);
  shotSimulationInterval = null;
}

function finishShotSimulation(elapsedSeconds: number) {
  applyShotSimulationTick(elapsedSeconds);
  matches.save(runtime.state);
  stopShotSimulation();
  runtime.state.machineSnapshot = {
    ...runtime.state.machineSnapshot,
    flow: 0,
    pressure: 0,
    profileFrame: 0,
    state: {
      state: "idle",
      substate: "ready",
    },
    targetFlow: 0,
    targetPressure: 0,
    timestamp: new Date(shotSimulationStartedAtMs + elapsedSeconds * 1000 + 500).toISOString(),
  };
  runtime.state.scaleSnapshot = runtime.state.scaleSnapshot
    ? {
        ...runtime.state.scaleSnapshot,
        timerValue: Math.round(elapsedSeconds * 1000),
        weightFlow: 0,
      }
    : null;
  broadcastState(["machine", "scale", "timeToReady"]);
}

function applyShotSimulationTick(elapsedSeconds: number) {
  const substate =
    elapsedSeconds < 0.8 ? "preparingForShot" : elapsedSeconds < 3 ? "preinfusion" : "pouring";
  const progress = Math.min(1, elapsedSeconds / 8);
  const pouringSeconds = Math.max(0, elapsedSeconds - 1.2);
  const flow = substate === "preparingForShot" ? 0 : roundTo(2.4 + Math.sin(elapsedSeconds) * 0.2);
  const pressure =
    substate === "preparingForShot" ? 0 : roundTo(Math.min(8.8, 2.2 + progress * 8.2));
  const weight = roundTo(Math.min(42, pouringSeconds * 1.45));

  runtime.state.machineSnapshot = {
    ...runtime.state.machineSnapshot,
    flow,
    pressure,
    profileFrame: elapsedSeconds < 1 ? 0 : elapsedSeconds < 6 ? 1 : 2,
    state: {
      state: "espresso",
      substate,
    },
    targetFlow: 2.5,
    targetPressure: substate === "preinfusion" ? 3 : 8.5,
    timestamp: new Date(shotSimulationStartedAtMs + elapsedSeconds * 1000).toISOString(),
  };

  runtime.state.scaleSnapshot = runtime.state.scaleSnapshot
    ? {
        ...runtime.state.scaleSnapshot,
        timerValue: Math.round(elapsedSeconds * 1000),
        timestamp: runtime.state.machineSnapshot.timestamp,
        weight,
        weightFlow: substate === "pouring" ? 1.4 : 0,
      }
    : null;
  matches.record(runtime.state.machineSnapshot, runtime.state.scaleSnapshot);
}

function summarizeRuntime() {
  return {
    checkpoints: gatewayScenarios[runtime.scenarioId].expectedCheckpoints,
    lastCheckpoint: runtime.lastCheckpoint,
    scenarioId: runtime.scenarioId,
    stepIndex: runtime.stepIndex,
  };
}

function findRouteFault(method: GatewayRouteFault["method"], path: string) {
  const decodedPath = decodeURIComponent(path);
  const faultIndex = runtime.activeFaults.findIndex(
    (entry) => entry.method === method && entry.path === decodedPath,
  );

  if (faultIndex === -1) {
    return null;
  }

  return {
    fault: runtime.activeFaults[faultIndex] ?? null,
    faultIndex,
  };
}

function takeRouteFault(method: GatewayRouteFault["method"], path: string) {
  const match = findRouteFault(method, path);

  if (!match) {
    return null;
  }

  const { fault, faultIndex } = match;

  if (fault?.once) {
    runtime.activeFaults.splice(faultIndex, 1);
  }

  return fault ?? null;
}

function mergeRuntimeState(
  current: GatewayScenarioState,
  patch: Partial<GatewayScenarioState>,
): GatewayScenarioState {
  const nextState = structuredClone(current);

  for (const [key, value] of Object.entries(patch) as Array<
    [keyof GatewayScenarioState, GatewayScenarioState[keyof GatewayScenarioState]]
  >) {
    if (value == null || Array.isArray(value) || typeof value !== "object") {
      nextState[key] = structuredClone(value) as never;
      continue;
    }

    const currentValue = nextState[key];

    if (currentValue != null && !Array.isArray(currentValue) && typeof currentValue === "object") {
      nextState[key] = mergeRecord(currentValue, value) as never;
      continue;
    }

    nextState[key] = structuredClone(value) as never;
  }

  return nextState;
}

function mergeRecord<T extends object>(current: T, patch: unknown): T {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
    return current;
  }

  const next = { ...current } as Record<string, unknown>;

  for (const [key, value] of Object.entries(patch)) {
    const currentValue = next[key];

    if (
      value &&
      currentValue &&
      !Array.isArray(value) &&
      !Array.isArray(currentValue) &&
      typeof value === "object" &&
      typeof currentValue === "object"
    ) {
      next[key] = mergeRecord(currentValue as Record<string, unknown>, value);
      continue;
    }

    next[key] = value;
  }

  return next as T;
}

async function readJsonBody(request: http.IncomingMessage) {
  const chunks: Buffer[] = [];

  for await (const chunk of request) {
    chunks.push(Buffer.from(chunk));
  }

  if (!chunks.length) {
    return null;
  }

  const rawBody = Buffer.concat(chunks).toString("utf8");

  if (!rawBody.trim()) {
    return null;
  }

  return JSON.parse(rawBody) as Record<string, unknown>;
}

function sendJson(response: http.ServerResponse, status: number, payload: unknown) {
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    ...corsHeaders(),
    "Content-Length": Buffer.byteLength(body),
    "Content-Type": "application/json",
  });
  response.end(body);
}

function corsHeaders() {
  return {
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "DELETE,GET,OPTIONS,POST,PUT",
    "Access-Control-Allow-Origin": "*",
  };
}

function getWebSocketChannel(path: string): GatewayStreamChannel | null {
  if (path === "/ws/v1/devices") {
    return "devices";
  }

  if (path === "/ws/v1/display") {
    return "display";
  }

  if (path === "/ws/v1/machine/shotState") return "shotState";

  if (path === "/ws/v1/machine/snapshot") {
    return "machine";
  }

  if (path === "/ws/v1/plugins/time-to-ready.reaplugin/timeToReady") {
    return "timeToReady";
  }

  if (path === "/ws/v1/scale/snapshot") {
    return "scale";
  }

  if (path === "/ws/v1/machine/waterLevels") {
    return "water";
  }

  return null;
}

function buildDevicesPayload() {
  const connectedDeviceCount = runtime.state.devices.filter(
    (device) => device.state === "connected",
  ).length;

  return {
    connectionStatus: {
      error: null,
      foundMachines: runtime.state.devices.filter((device) => device.type === "machine"),
      foundScales: runtime.state.devices.filter((device) => device.type === "scale"),
      pendingAmbiguity: null,
      phase: connectedDeviceCount > 0 ? "ready" : "idle",
    },
    devices: runtime.state.devices,
    scanning: false,
    timestamp: new Date().toISOString(),
  };
}

function updateDisplayBrightness(brightness: number) {
  runtime.state.displayState = {
    ...runtime.state.displayState,
    brightness,
    lowBatteryBrightnessActive: false,
    requestedBrightness: brightness,
  };
}

function updateWakeLockOverride(enabled: boolean) {
  runtime.state.displayState = {
    ...runtime.state.displayState,
    wakeLockEnabled: enabled,
    wakeLockOverride: enabled,
  };
}

function getNextSnapshotTimestamp(timestamp: string) {
  const previousTimestampMs = Date.parse(timestamp);

  if (!Number.isFinite(previousTimestampMs)) {
    return new Date().toISOString();
  }

  return new Date(previousTimestampMs + 1_000).toISOString();
}

function roundTo(value: number, digits = 1) {
  const multiplier = 10 ** digits;
  return Math.round(value * multiplier) / multiplier;
}

function handleDevicesCommand(rawMessage: string, websocket: WebSocket) {
  try {
    const message = JSON.parse(rawMessage) as {
      command?: string;
      connect?: boolean;
      deviceId?: string;
    };

    if (message.command === "scan") {
      const shouldConnect = message.connect !== false;
      const candidateScale = runtime.state.devices.find(
        (device) => device.type === "scale" && device.state !== "connected",
      );

      if (shouldConnect && candidateScale) {
        candidateScale.state = "connected";
        runtime.state.bridgeSettings = {
          ...runtime.state.bridgeSettings,
          preferredScaleId: candidateScale.id,
        };
        runtime.state.scaleSnapshot ??= {
          batteryLevel: 79,
          timerValue: 0,
          timestamp: new Date().toISOString(),
          weight: 0,
          weightFlow: 0,
        };
        broadcastState(["devices", "scale"]);
        return;
      }

      broadcastState(["devices"]);
      return;
    }

    if (message.command === "connect" && message.deviceId) {
      const device = runtime.state.devices.find((entry) => entry.id === message.deviceId);

      if (!device) {
        return;
      }

      device.state = "connected";

      if (device.type === "scale") {
        runtime.state.bridgeSettings = {
          ...runtime.state.bridgeSettings,
          preferredScaleId: device.id,
        };
        runtime.state.scaleSnapshot ??= {
          batteryLevel: 80,
          timerValue: 0,
          timestamp: new Date().toISOString(),
          weight: 0,
          weightFlow: 0,
        };
        broadcastState(["devices", "scale"]);
        return;
      }

      broadcastState(["devices"]);
      return;
    }

    if (message.command === "disconnect" && message.deviceId) {
      const device = runtime.state.devices.find((entry) => entry.id === message.deviceId);

      if (!device) {
        return;
      }

      device.state = "disconnected";

      if (device.type === "scale") {
        runtime.state.scaleSnapshot = null;
        broadcastState(["scale"]);
      }

      broadcastState(["devices"]);
      return;
    }
  } catch (error) {
    websocket.send(
      JSON.stringify({
        error: error instanceof Error ? error.message : "Invalid devices command",
      }),
    );
  }
}

function handleDisplayCommand(rawMessage: string, websocket: WebSocket) {
  try {
    const message = JSON.parse(rawMessage) as {
      brightness?: number;
      command?: string;
    };

    if (message.command === "setBrightness") {
      updateDisplayBrightness(Number(message.brightness ?? runtime.state.displayState.brightness));
      broadcastState(["display"]);
      return;
    }

    if (message.command === "requestWakeLock") {
      updateWakeLockOverride(true);
      broadcastState(["display"]);
      return;
    }

    if (message.command === "releaseWakeLock") {
      updateWakeLockOverride(false);
      broadcastState(["display"]);
      return;
    }
  } catch (error) {
    websocket.send(
      JSON.stringify({
        error: error instanceof Error ? error.message : "Invalid display command",
      }),
    );
  }
}

function buildTimeToReadyPayload(snapshot: GatewayScenarioState["machineSnapshot"]) {
  const currentTemp = snapshot.groupTemperature;
  const targetTemp = snapshot.targetGroupTemperature;
  const gap = targetTemp - currentTemp;

  if (snapshot.state.state === "sleeping") {
    return {
      currentTemp,
      message: null,
      remainingTimeMs: null,
      status: "not_heating",
      targetTemp,
      timestamp: Date.now(),
    };
  }

  if (gap <= 0) {
    return {
      currentTemp,
      message: "Target temperature reached",
      remainingTimeMs: 0,
      status: "reached",
      targetTemp,
      timestamp: Date.now(),
    };
  }

  return {
    currentTemp,
    message: "Collecting temperature data...",
    remainingTimeMs: null,
    status: "insufficient_data",
    targetTemp,
    timestamp: Date.now(),
  };
}

function normalizeMethod(method: string | undefined): GatewayRouteFault["method"] {
  if (method === "DELETE" || method === "POST" || method === "PUT") {
    return method;
  }

  return "GET";
}

function isScenarioId(value: unknown): value is GatewayScenarioId {
  return typeof value === "string" && value in gatewayScenarios;
}

function getFlagValue(flag: string) {
  const flagIndex = process.argv.indexOf(flag);

  if (flagIndex === -1) {
    return null;
  }

  return process.argv[flagIndex + 1] ?? null;
}

function delay(milliseconds: number) {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}
