import { createServer, request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { networkInterfaces } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { access, mkdtemp, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { promisify } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import { brotliDecompressSync, gunzipSync, inflateRawSync, inflateSync } from "node:zlib";

const execFileAsync = promisify(execFile);

const rootDir = fileURLToPath(new URL("..", import.meta.url));
const distDir = path.join(rootDir, "dist");
const zipName = "espresso-cockpit.zip";
const zipPath = path.join(rootDir, zipName);
const manifestPath = path.join(distDir, "manifest.json");

loadLocalEnvFile(path.join(rootDir, ".env"));

const tabletGatewayOrigin = getRequiredGatewayOrigin("TABLET_GATEWAY_ORIGIN");
const deployHost = process.env.SKIN_DEPLOY_HOST ?? getPreferredLanAddress();
const deployPort = Number(process.env.SKIN_DEPLOY_PORT ?? "9000");
const bindHost = deployHost === "127.0.0.1" ? deployHost : "0.0.0.0";

async function main() {
  await access(distDir);

  console.log(`Checking Streamline Gateway at ${tabletGatewayOrigin}...`);
  const installedSkins = await getInstalledSkins(tabletGatewayOrigin);

  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const skinId = manifest.id;
  if (!skinId) {
    throw new Error(`Missing skin id in ${manifestPath}`);
  }

  await checkDeployPort(deployPort);
  const archiveUrl = `http://${deployHost}:${deployPort}/${zipName}`;
  findInstallation(installedSkins, skinId, archiveUrl);
  if (installedSkins.length === 0) {
    const build = await getJson(`${tabletGatewayOrigin}/api/v1/info`);
    if (build?.version !== "0.9.5" || build.commit !== "6b7d11b99594198d3a6f699f687684930e38dc3d") {
      throw new Error(
        "Empty skin list. Cannot confirm the Decaid v0.9.5 build. No install attempted.",
      );
    }
  }

  const stampedManifest = {
    ...manifest,
    version: await buildDeployVersion(manifest.version),
  };
  await writeFile(manifestPath, `${JSON.stringify(stampedManifest, null, 2)}\n`, "utf8");

  await writeShotAnalysisProvision(path.join(distDir, "shot-analysis-provision.json"));

  console.log(`Packaging ${skinId}@${stampedManifest.version} from dist/...`);
  await packageSkin();

  const zipStats = await stat(zipPath);
  const server = createZipServer(zipPath, zipName);

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(deployPort, bindHost, resolve);
  });

  console.log(`Serving ${zipName} (${zipStats.size} bytes) from ${archiveUrl}`);

  try {
    await fetchWithContext(archiveUrl, { method: "HEAD" }, 5_000);
    const installResult = await sendJson(
      "POST",
      `${tabletGatewayOrigin}/api/v1/webui/skins/install/url`,
      {
        url: archiveUrl,
      },
    );
    expectSupportedSkinIds(installResult);
    if (
      installResult?.success !== true ||
      installResult.url !== archiveUrl ||
      Object.keys(installResult).some((key) => !["success", "message", "url"].includes(key))
    ) {
      throw new Error(
        "Unexpected install response. Check the installed skins before trying again.",
      );
    }
    const skins = await getJson(`${tabletGatewayOrigin}/api/v1/webui/skins`);
    expectSkin("Installed", findInstallation(skins, skinId, archiveUrl), stampedManifest);

    const defaultUrl = `${tabletGatewayOrigin}/api/v1/webui/skins/default`;
    const defaultResult = await sendJson("PUT", defaultUrl, { skinId });
    if (
      defaultResult?.success !== true ||
      (defaultResult.skinId !== undefined && defaultResult.skinId !== skinId) ||
      Object.keys(defaultResult).some((key) => !["success", "message", "skinId"].includes(key))
    ) {
      throw new Error("Unexpected default skin response. Check the default in Decaid.");
    }
    const defaultSkin = await getJson(defaultUrl);
    expectSkin("Default", defaultSkin, stampedManifest);
    const metadata = defaultSkin.reaMetadata;
    if (
      hasManifestId(defaultSkin) ||
      (metadata?.skinId !== undefined && metadata.skinId !== skinId) ||
      (metadata?.sourceUrl !== undefined && metadata.sourceUrl !== archiveUrl)
    ) {
      throw new Error("Conflicting default skin identity or source. Check the default in Decaid.");
    }

    const { serving, port: webPort } = await getJson(
      `${tabletGatewayOrigin}/api/v1/webui/server/status`,
    );
    if (serving !== true || !Number.isInteger(webPort) || webPort < 1 || webPort > 65535) {
      throw new Error("WebUI server is not serving on a valid port.");
    }
    const webOrigin = `http://${new URL(tabletGatewayOrigin).hostname}:${webPort}`;
    const served = await getJson(`${webOrigin}/manifest.json`);
    expectSkin("Served", served, stampedManifest);

    console.log(`Install response: ${JSON.stringify(installResult)}`);
    console.log(`Default response: ${JSON.stringify(defaultResult)}`);
    console.log(
      `Tablet skins: ${skins.map((skin) => `${skin.id}@${skin.version ?? "unknown"}`).join(", ")}`,
    );
    console.log(`Activated version: ${served.version}`);
    console.log(`Open on tablet: http://localhost:${webPort}/`);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }

        resolve();
      });
    });
  }
}

async function packageSkin() {
  const staging = await mkdtemp(path.join(rootDir, ".skin-"));
  const archive = path.join(staging, zipName);
  try {
    const output = await open(archive, "wx", 0o600);
    try {
      const zip = spawn("zip", ["-qr", "-", "."], {
        cwd: distDir,
        stdio: ["ignore", output.fd, "inherit"],
      });
      const [code, signal] = await once(zip, "close");
      if (code !== 0) throw new Error(`zip failed (${signal ?? code})`);
    } finally {
      await output.close();
    }
    await rename(archive, zipPath);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

function expectSkin(label, actual, expected) {
  if (actual?.id !== expected.id || actual?.version !== expected.version) {
    throw new Error(
      `${label} skin mismatch: expected ${expected.id}@${expected.version}, got ${actual?.id ?? "missing"}@${actual?.version ?? "unknown"}.`,
    );
  }
}

async function buildDeployVersion(baseVersion) {
  const timestamp = new Date()
    .toISOString()
    .replace(/[-:.Z]/g, "")
    .replace("T", ".");
  const gitSha = await getGitShortSha();
  const suffix = ["dev", timestamp, gitSha].filter(Boolean).join(".");

  return `${baseVersion}-${suffix}`;
}

async function getGitShortSha() {
  try {
    const { stdout } = await execFileAsync("git", ["rev-parse", "--short", "HEAD"], {
      cwd: rootDir,
    });

    return stdout.trim();
  } catch {
    return null;
  }
}

function createZipServer(filePath, servedName) {
  return createServer(async (request, response) => {
    const pathname = request.url?.split("?")[0] ?? "/";

    if (pathname !== `/${servedName}`) {
      response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("Not found");
      return;
    }

    try {
      const file = await readFile(filePath);

      response.writeHead(200, {
        "Content-Type": "application/zip",
        "Content-Length": file.byteLength,
        "Cache-Control": "no-store",
      });
      response.end(file);
    } catch (error) {
      response.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      response.end(error instanceof Error ? error.message : "Unable to read zip");
    }
  });
}

const transientConnectionErrors = new Set([
  "EHOSTDOWN",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
]);

async function getInstalledSkins(origin) {
  const url = `${origin}/api/v1/webui/skins`;
  const deadline = performance.now() + 15_000;

  const maxAttempts = 15;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const remaining = Math.floor(deadline - performance.now());
    if (remaining <= 0) break;
    try {
      const skins = await getJson(url, Math.min(3_000, remaining));
      if (performance.now() < deadline) return skins;
      break;
    } catch (error) {
      const failure = error.cause;
      const transient =
        failure?.name === "TimeoutError" || transientConnectionErrors.has(failure?.code);
      if (!transient) throw error;
      if (attempt === maxAttempts || deadline - performance.now() <= 1_000) break;
      console.warn(`${error.message}. Retrying gateway check.`);
      await delay(1_000);
    }
  }

  throw new Error(
    `Gateway check exhausted its retry budget (${maxAttempts} attempts or 15 seconds). Check TABLET_GATEWAY_ORIGIN (${origin}).`,
  );
}

function findInstallation(skins, skinId, archiveUrl) {
  if (!Array.isArray(skins)) throw new Error("Invalid skin list.");
  const ids = new Set();
  for (const skin of skins) {
    expectSupportedSkinIds(skin);
    const metadataId = skin?.reaMetadata?.skinId;
    if (
      typeof skin?.id !== "string" ||
      !skin.id.trim() ||
      ids.has(skin.id) ||
      (metadataId !== undefined && metadataId !== skin.id)
    ) {
      throw new Error("Invalid skin list. Expected unique, consistent skin IDs.");
    }
    ids.add(skin.id);
  }

  const installed = skins.find((skin) => skin.id === skinId);
  if (skins.some((skin) => skin.id !== skinId && skin.reaMetadata?.sourceUrl === archiveUrl)) {
    throw new Error(
      `Source conflict for ${skinId}. Another installation uses this archive URL. Check the installed skins in Decaid.`,
    );
  }
  if (installed && installed.reaMetadata?.sourceUrl !== archiveUrl) {
    throw new Error(
      `Source conflict for ${skinId}. The installed source does not match ${archiveUrl}. Check SKIN_DEPLOY_HOST and SKIN_DEPLOY_PORT against the original archive URL.`,
    );
  }

  return installed;
}

function hasManifestId(skin) {
  return skin?.manifestId !== undefined || skin?.reaMetadata?.manifestId !== undefined;
}

function expectSupportedSkinIds(skin) {
  if (hasManifestId(skin)) {
    throw new Error(
      "Unsupported Bridge skin API with separate installation IDs and manifestId. This installer targets Decaid v0.9.5.",
    );
  }
}

async function getJson(url, timeoutMs = 10_000) {
  const headers = { "Cache-Control": "no-cache", Pragma: "no-cache" };
  return JSON.parse(await fetchWithContext(url, { headers }, timeoutMs));
}

async function sendJson(method, url, body) {
  const text = await fetchWithContext(
    url,
    {
      method,
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    },
    20_000,
  );

  return JSON.parse(text);
}

async function readResponse(response) {
  const maxOutputLength = 4 * 1024 * 1024;
  const chunks = [];
  let size = 0;
  for await (const chunk of response) {
    size += chunk.length;
    if (size > maxOutputLength) throw new Error("Response exceeds 4 MiB.");
    chunks.push(chunk);
  }

  let bytes = Buffer.concat(chunks, size);
  const encodings = (response.headers["content-encoding"] ?? "identity").split(",");
  if (encodings.length > 5) throw new Error("Too many Content-Encoding layers.");
  for (const value of encodings.reverse()) {
    const encoding = value.trim().toLowerCase();
    if (encoding === "identity") continue;
    if (encoding === "gzip" || encoding === "x-gzip")
      bytes = gunzipSync(bytes, { maxOutputLength });
    else if (encoding === "br") bytes = brotliDecompressSync(bytes, { maxOutputLength });
    else if (encoding === "deflate") {
      const inflate = (bytes[0] & 15) === 8 ? inflateSync : inflateRawSync;
      bytes = inflate(bytes, { maxOutputLength });
    } else throw new Error(`Unsupported Content-Encoding: ${encoding}`);
  }
  return new TextDecoder().decode(bytes);
}

async function fetchWithContext(url, { method = "GET", headers, body }, timeoutMs) {
  const request = new URL(url).protocol === "https:" ? httpsRequest : httpRequest;
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(new DOMException("Request timed out", "TimeoutError")),
    timeoutMs,
  );
  let errorTimeout;
  try {
    const response = await new Promise((resolve, reject) => {
      const requestHeaders = { "Accept-Encoding": "gzip, deflate, br", ...headers };
      request(
        url,
        { method, headers: requestHeaders, agent: false, signal: controller.signal },
        resolve,
      )
        .on("error", reject)
        .on("upgrade", (reply, socket) => {
          socket.destroy();
          reject(new Error(`Unexpected protocol upgrade: ${reply.statusCode}`));
        })
        .end(body);
    });
    const status = response.statusCode;
    if (status === 200) return await readResponse(response);

    errorTimeout = setTimeout(() => response.destroy(), 250);
    const detail = await readResponse(response).catch(() => "");
    const reason = status === 401 || status === 403 ? "Bridge refused access" : "Request failed";
    throw new Error(`${reason}: ${status} ${detail.slice(0, 500)}`);
  } catch (error) {
    const failure =
      controller.signal.aborted && (error.name === "AbortError" || error.code === "ECONNRESET")
        ? controller.signal.reason
        : error;
    const detail = failure.code === "ECONNRESET" ? "Connection terminated" : failure.message;
    throw new Error(`${method} ${url} failed: ${detail}`, { cause: failure });
  } finally {
    clearTimeout(timeout);
    clearTimeout(errorTimeout);
  }
}

// Bundles SHOT_ANALYSIS_* from .env into the skin so the tablet provisions
// itself on boot — a long API key is not typable on the tablet (ADR 0002).
async function writeShotAnalysisProvision(filePath) {
  const provider = process.env.SHOT_ANALYSIS_PROVIDER?.trim() || "anthropic";
  const apiKey = process.env.SHOT_ANALYSIS_API_KEY?.trim() ?? "";
  const baseUrl = process.env.SHOT_ANALYSIS_BASE_URL?.trim() ?? "";
  const model = process.env.SHOT_ANALYSIS_MODEL?.trim() ?? "";

  if (provider !== "anthropic" && provider !== "openai-compatible") {
    throw new Error(
      `Invalid SHOT_ANALYSIS_PROVIDER "${provider}". Use "anthropic" or "openai-compatible".`,
    );
  }

  const configured = provider === "anthropic" ? apiKey !== "" : baseUrl !== "" && model !== "";

  await rm(filePath, { force: true });
  if (!configured) return;

  await writeFile(filePath, `${JSON.stringify({ apiKey, baseUrl, model, provider }, null, 2)}\n`, {
    flag: "wx",
    mode: 0o600,
  });
  console.log(`Bundling shot analysis provisioning (${provider}).`);
}

function loadLocalEnvFile(filePath) {
  try {
    process.loadEnvFile(filePath);
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
      return;
    }

    throw error;
  }
}

function getRequiredGatewayOrigin(name) {
  const value = process.env[name]?.trim();

  if (!value) {
    throw new Error(`Missing ${name}. Set it in .env or your shell environment.`);
  }

  let parsedUrl;

  try {
    parsedUrl = new URL(value);
  } catch {
    throw new Error(`Invalid ${name}: ${value}`);
  }

  if (!["http:", "https:"].includes(parsedUrl.protocol)) {
    throw new Error(`Invalid ${name} protocol: ${parsedUrl.protocol}`);
  }

  return parsedUrl.origin;
}

function getPreferredLanAddress() {
  const networks = networkInterfaces();
  const candidates = [];

  for (const entries of Object.values(networks)) {
    for (const entry of entries ?? []) {
      if (entry.family !== "IPv4" || entry.internal) {
        continue;
      }

      candidates.push(entry.address);
    }
  }

  const preferred =
    candidates.find((address) => address.startsWith("192.168.")) ??
    candidates.find((address) => address.startsWith("10.")) ??
    candidates.find((address) => /^172\.(1[6-9]|2\d|3[0-1])\./.test(address)) ??
    candidates[0];

  if (!preferred) {
    throw new Error("Unable to determine a LAN IPv4 address. Set SKIN_DEPLOY_HOST explicitly.");
  }

  return preferred;
}

async function checkDeployPort(port) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("SKIN_DEPLOY_PORT must be an integer from 1 to 65535.");
  }
  await new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", (error) => {
      reject(
        new Error(
          `Source conflict: cannot bind SKIN_DEPLOY_PORT=${port} (${error.code}). Free the original port and retry.`,
        ),
      );
    });
    probe.listen(port, bindHost, () => probe.close(resolve));
  });
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
