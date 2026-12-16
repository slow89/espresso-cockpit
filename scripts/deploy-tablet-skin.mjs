import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { access, readFile, rm, stat, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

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
  await expectGatewayReachable(tabletGatewayOrigin);

  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const stampedManifest = {
    ...manifest,
    version: await buildDeployVersion(manifest.version),
  };
  await writeFile(manifestPath, `${JSON.stringify(stampedManifest, null, 2)}\n`, "utf8");

  const skinId = manifest.id;
  const port = await findAvailablePort(deployPort);

  if (!skinId) {
    throw new Error(`Missing skin id in ${manifestPath}`);
  }

  await writeShotAnalysisProvision(path.join(distDir, "shot-analysis-provision.json"));

  console.log(`Packaging ${skinId}@${stampedManifest.version} from dist/...`);
  await execFileAsync("zip", ["-rFS", zipPath, "."], { cwd: distDir });

  const zipStats = await stat(zipPath);
  const server = createZipServer(zipPath, zipName);

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, bindHost, resolve);
  });

  const archiveUrl = `http://${deployHost}:${port}/${zipName}`;

  console.log(`Serving ${zipName} (${zipStats.size} bytes) from ${archiveUrl}`);

  try {
    await expectReachable(archiveUrl);
    const installResult = await postJson(`${tabletGatewayOrigin}/api/v1/webui/skins/install/url`, {
      url: archiveUrl,
    });
    const skins = await getJson(`${tabletGatewayOrigin}/api/v1/webui/skins`);
    expectSkin(
      "Installed",
      skins.find((skin) => skin.id === skinId),
      stampedManifest,
    );

    const defaultUrl = `${tabletGatewayOrigin}/api/v1/webui/skins/default`;
    const defaultResult = await putJson(defaultUrl, { skinId });
    expectSkin("Default", await getJson(defaultUrl), stampedManifest);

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
    .replace(/[-:]/g, "")
    .replace(/\..+$/, "")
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

async function expectReachable(url) {
  const response = await fetchWithContext(url, { method: "HEAD" }, 5_000);

  if (!response.ok) {
    throw new Error(`Archive check failed for ${url}: ${response.status}`);
  }
}

async function expectGatewayReachable(origin) {
  const url = `${origin}/api/v1/webui/skins`;
  let response;

  try {
    response = await fetchWithContext(url, {}, 10_000);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      [
        message,
        "Check TABLET_GATEWAY_ORIGIN points to a running Streamline Gateway on port 8080.",
      ].join("\n"),
    );
  }

  if (!response.ok) {
    const text = await readResponseText(response);
    throw new Error(
      [
        `Gateway check failed for ${url}: ${response.status}${text ? ` ${text}` : ""}`,
        "Check TABLET_GATEWAY_ORIGIN points to a running Streamline Gateway on port 8080.",
      ].join("\n"),
    );
  }

  await response.arrayBuffer();
}

async function getJson(url) {
  const response = await fetchWithContext(url, { cache: "no-store", redirect: "error" }, 10_000);

  if (!response.ok) {
    const text = await readResponseText(response);
    throw new Error(`GET ${url} failed: ${response.status}${text ? ` ${text}` : ""}`);
  }

  return response.json();
}

async function postJson(url, body) {
  return sendJson("POST", url, body);
}

async function putJson(url, body) {
  return sendJson("PUT", url, body);
}

async function sendJson(method, url, body) {
  const response = await fetchWithContext(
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

  const text = await response.text();
  const data = text ? safeJsonParse(text) : {};

  if (!response.ok) {
    throw new Error(`${method} ${url} failed: ${response.status} ${text}`);
  }

  return data;
}

async function fetchWithContext(url, options, timeoutMs) {
  const method = options.method ?? "GET";

  try {
    return await fetch(url, {
      ...options,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const cause =
      error instanceof Error && error.cause instanceof Error ? ` (${error.cause.message})` : "";

    throw new Error(`${method} ${url} failed: ${message}${cause}`);
  }
}

async function readResponseText(response) {
  const text = await response.text();
  return text.length > 500 ? `${text.slice(0, 500)}...` : text;
}

function safeJsonParse(value) {
  try {
    return JSON.parse(value);
  } catch {
    return value;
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

  if (!configured) {
    await rm(filePath, { force: true });
    return;
  }

  await writeFile(
    filePath,
    `${JSON.stringify({ apiKey, baseUrl, model, provider }, null, 2)}\n`,
    "utf8",
  );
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

async function findAvailablePort(startPort) {
  for (let port = startPort; port < startPort + 20; port += 1) {
    const available = await new Promise((resolve) => {
      const probe = createServer();

      probe.once("error", () => resolve(false));
      probe.listen(port, bindHost, () => {
        probe.close(() => resolve(true));
      });
    });

    if (available) {
      return port;
    }
  }

  throw new Error(`Unable to find an open port starting at ${startPort}.`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
