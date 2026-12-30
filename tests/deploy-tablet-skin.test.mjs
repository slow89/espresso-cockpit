import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import {
  copyFile,
  link,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { brotliCompressSync, deflateRawSync, deflateSync, gzipSync } from "node:zlib";

import { expect, onTestFinished, test } from "vitest";

const run = promisify(execFile);
const host = "127.0.0.1";
const prior = { id: "espresso-cockpit", version: "0.1.3" };
const skins = "/api/v1/webui/skins";
const legacyBuild = { version: "0.9.5", commit: "6b7d11b99594198d3a6f699f687684930e38dc3d" };
const refusal = { error: "This API does not accept browser requests started by another site" };

async function listen(server) {
  server.listen(0, host);
  await once(server, "listening");
  onTestFinished(() => server.close());
  return server.address().port;
}

async function writePage(cwd, page) {
  const file = path.join(cwd, "dist/index.html");
  await writeFile(file, page);
  await utimes(file, 1700000000, 1700000000);
}

async function deploy(scenario) {
  const cwd = await mkdtemp(path.join(tmpdir(), "tablet-skin-"));
  onTestFinished(() => rm(cwd, { recursive: true, force: true }));
  await mkdir(path.join(cwd, "scripts"));
  await mkdir(path.join(cwd, "dist"));
  const script = "scripts/deploy-tablet-skin.mjs";
  await copyFile(script, path.join(cwd, script));
  await writeFile(
    path.join(cwd, "dist/manifest.json"),
    JSON.stringify({ ...prior, version: "0.1.4" }),
  );

  await scenario.prepare?.(cwd);
  if (scenario.page) await writePage(cwd, scenario.page);

  const probe = createServer();
  const port = await listen(probe);
  const sourceUrl = `http://${host}:${port}/espresso-cockpit.zip`;
  const original = {
    ...prior,
    reaMetadata: {
      sourceUrl:
        scenario === "changed host" ? sourceUrl.replace(host, "previous.example") : sourceUrl,
    },
  };
  let installed = original;
  let selected = scenario === "changed URL" ? prior.id : "other";
  const writes = [];
  const reads = [];
  const trace = [];
  let firstRead;
  let cancelled = 0;

  const webPort = await listen(
    createServer((req, res) => {
      if (req.url !== "/manifest.json") return res.writeHead(404).end();
      if (scenario === "timeout") return;
      const served =
        scenario === "stale manifest"
          ? prior
          : {
              id: scenario === "wrong manifest" ? "other" : installed.id,
              version: installed.version,
            };
      trace.push(`GET /manifest.json -> ${served.id}@${served.version}`);
      res.end(JSON.stringify(served));
    }),
  );

  const gatewayPort = await listen(
    createServer(async (req, res) => {
      const route = `${req.method} ${req.url}`;
      const requests = req.method === "GET" ? reads : writes;
      requests.push(route);
      if (scenario.method === req.method && requests.filter((r) => r === route).length === 1) {
        trace.push(`${route} -> ${scenario.status}`);
        if (scenario.status === 101)
          return res.writeHead(101, { connection: "Upgrade", upgrade: "websocket" }).end();
        const headers = scenario.status === 421 ? {} : { location: req.url };
        return res.writeHead(scenario.status, headers).end();
      }
      const reply = (body, status = 200) => {
        trace.push(`${route} -> ${status} ${JSON.stringify(body)}`);
        if (scenario.encode) {
          res.setHeader("Content-Encoding", scenario.encoding);
          return res.writeHead(status).end(scenario.encode(JSON.stringify(body)));
        }
        res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
      };
      if (req.method === "GET") {
        firstRead ??= performance.now();
        if (scenario === "offline for five seconds" && performance.now() - firstRead < 5_000)
          return req.socket.destroy();
        if (scenario === "body disconnect" && reads.length === 1) {
          res.write("[", () => setTimeout(() => res.destroy(), 50));
          return;
        }
        if (scenario === "stalled body" || scenario === "stalled denial") {
          res.on("close", () => cancelled++);
          res.writeHead(scenario === "stalled denial" ? 403 : 200);
          res.write("[");
          return;
        }
        if (scenario === "denied") return reply(refusal, 403);
        if (scenario === "unauthorized") return reply({}, 401);
        if (scenario === "invalid list") return reply([{}]);
        if (scenario === "HTTP error") return reply({}, 503);
        if (scenario === "timeout once" && reads.length === 1) return;
        if (scenario === "disconnect always") return req.socket.destroy();
        if (scenario === "disconnect once" && reads.length === 1) return req.socket.destroy();
        if (req.url === "/api/v1/info") return reply(scenario.build ?? legacyBuild);
        if (req.url === skins) {
          if (reads.length === 1 && scenario.build) return reply([]);
          if (reads.length === 1 && (scenario === "fresh" || scenario === "busy fresh port"))
            return reply([]);
          if (scenario === "duplicate ID") return reply([installed, prior]);
          if (scenario === "nested manifestId")
            return reply([{ ...installed, reaMetadata: { sourceUrl, manifestId: prior.id } }]);
          if (writes.length) {
            if (scenario === "missing source") return reply([{ ...installed, reaMetadata: null }]);
            if (scenario === "different source")
              return reply([{ ...installed, reaMetadata: { sourceUrl: sourceUrl + "?other" } }]);
            if (scenario === "duplicate after install") return reply([installed, prior]);
            if (scenario === "shared source")
              return reply([installed, { ...installed, id: "copy" }]);
            if (scenario === "malformed sibling") return reply([installed, {}]);
            if (scenario === "wrong metadata ID")
              return reply([{ ...installed, reaMetadata: { sourceUrl, skinId: "other" } }]);
          }
          if (scenario === "untracked") return reply([prior]);
          if (scenario === "side by side")
            return reply([
              { ...installed, manifestId: prior.id },
              { id: "copy", manifestId: prior.id },
            ]);
          if (scenario === "new Bridge without Cockpit")
            return reply([{ id: "bundled", manifestId: "bundled", isBundled: true }]);
          if (scenario === "different installation")
            return reply([{ ...prior, id: "cockpit-fork", manifestId: prior.id }]);
          if (scenario === "URL in use") return reply([{ ...installed, id: "other" }]);
          return reply([installed]);
        }
        if (req.url === skins + "/default") {
          if (scenario === "stale default") return reply(prior);
          return reply({ ...installed, id: selected, ...scenario.defaultSkin });
        }
        if (req.url === "/api/v1/webui/server/status")
          return reply({ serving: scenario !== "stopped", port: webPort });
        return reply({}, 404);
      }
      if (scenario === "install denied") return reply(refusal, 403);
      if (scenario === "lost response") return req.socket.destroy();
      let body = "";
      for await (const chunk of req) body += chunk;
      try {
        if (route === "POST " + skins + "/install/url") {
          const { url } = JSON.parse(body);
          if (new URL(url).hostname !== host) return reply({}, 400);
          const archive = await fetch(url, { redirect: "error" });
          await writeFile(
            path.join(cwd, "received.zip"),
            new Uint8Array(await archive.arrayBuffer()),
          );
          const { stdout } = await run("unzip", ["-p", "received.zip", "manifest.json"], { cwd });
          const manifest = JSON.parse(stdout);
          trace.push(`ZIP ${url} -> ${manifest.id}@${manifest.version}`);
          if (manifest.id === prior.id && url !== sourceUrl) {
            return reply({ error: `Already installed from ${sourceUrl}, rejected ${url}` }, 500);
          }
          if (scenario !== "stale install")
            installed = {
              id: manifest.id,
              version: manifest.version,
              reaMetadata: { sourceUrl: url },
            };
          if (scenario === "new installation response")
            return reply({ success: true, id: "copy", manifestId: prior.id, url });
          if (scenario === "pending install") return reply({ success: true, url }, 202);
          return reply({ success: true, url, ...scenario.installReply });
        }
        if (route === "PUT " + skins + "/default") {
          if (scenario !== "wrong default") selected = JSON.parse(body).skinId;
          if (scenario === "stalled default body") {
            res.on("close", () => cancelled++);
            res.write("{");
            return;
          }
          if (scenario === "lost default response") return req.socket.destroy();
          if (scenario === "failed default") return reply({ success: false });
          if (scenario === "conflicting default") return reply({ success: true, skinId: "copy" });
          return reply({ success: true, skinId: selected });
        }
        return reply({}, 404);
      } catch (error) {
        return reply({ error: String(error) }, 500);
      }
    }),
  );

  if (scenario !== "changed URL" && scenario !== "busy fresh port")
    await new Promise((resolve) => probe.close(resolve));
  const options = {
    cwd,
    env: {
      PATH: scenario.failZip ? cwd : process.env.PATH,
      TABLET_GATEWAY_ORIGIN: `http://${host}:${gatewayPort}`,
      SHOT_ANALYSIS_API_KEY: scenario.provision ? "fictional-key" : "",
      SKIN_DEPLOY_HOST: host,
      SKIN_DEPLOY_PORT: String(port),
    },
    timeout: 27_000,
  };
  const args = scenario.mask
    ? ["--import", `data:text/javascript,process.umask(${scenario.mask})`, script]
    : [script];
  const runInstaller = () => run(process.execPath, args, options);
  const result = await runInstaller().then(
    ({ stdout, stderr }) => ({ code: 0, stdout, stderr }),
    (error) => error,
  );
  if (process.env.TRACE_DEPLOY) {
    console.log(
      [
        JSON.stringify(scenario),
        ...trace,
        result.stdout.trim(),
        result.stderr.trim(),
        `exit ${result.code}, installed ${installed.id}@${installed.version} from ${installed.reaMetadata.sourceUrl}, default ${selected}`,
      ]
        .filter(Boolean)
        .join("\n"),
    );
  }
  return {
    cwd,
    runInstaller,
    result,
    installed,
    original,
    selected,
    reads,
    writes,
    webPort,
    cancelled,
    elapsed: performance.now() - firstRead,
  };
}

const install = `POST ${skins}/install/url`;
const setDefault = `PUT ${skins}/default`;
for (const status of [101, 307, 308, 421]) {
  test.each([
    ["GET", []],
    ["POST", [install]],
    ["PUT", [install, setDefault]],
  ])(`stops at a ${status} response to %s without replay`, async (method, expectedWrites) => {
    const { result, reads, writes } = await deploy({ status, method });
    expect(writes).toEqual(expectedWrites);
    expect(reads).toEqual(Array(method === "PUT" ? 2 : 1).fill(`GET ${skins}`));
    expect(result.code).toBe(1);
    expect(result.stderr).toContain(String(status));
    expect(result.stdout).not.toContain("Activated version:");
  });
}

test.each(["disconnect once", "timeout once", "offline for five seconds", "body disconnect"])(
  "retries the preflight after %s and installs only once",
  async (scenario) => {
    const { result, reads, writes } = await deploy(scenario);
    expect(result.code, result.stderr).toBe(0);
    expect(reads.slice(0, 2)).toEqual([`GET ${skins}`, `GET ${skins}`]);
    expect(writes).toEqual([`POST ${skins}/install/url`, `PUT ${skins}/default`]);
  },
  20_000,
);

test.each(["disconnect always", "stalled body"])(
  "bounds %s by the 15-second deadline",
  async (scenario) => {
    const { result, reads, writes, elapsed, cancelled } = await deploy(scenario);
    if (scenario === "stalled body") expect(cancelled).toBe(reads.length);
    expect(reads.length).toBeGreaterThan(1);
    expect(result.code).toBe(1);
    expect(elapsed).toBeGreaterThanOrEqual(14_000);
    expect(elapsed).toBeLessThan(18_000);
    expect(reads.length).toBeLessThanOrEqual(15);
    expect(reads).toEqual(Array(reads.length).fill(`GET ${skins}`));
    expect(writes).toEqual([]);
  },
  25_000,
);

test("reports a stalled denial promptly without retrying it", async () => {
  const { result, reads, writes, elapsed } = await deploy("stalled denial");
  expect(result.code).toBe(1);
  expect(result.stderr).toContain("403");
  expect(reads).toEqual([`GET ${skins}`]);
  expect(writes).toEqual([]);
  expect(elapsed).toBeLessThan(2_000);
});

test.each([
  {},
  { version: "0.9.5" },
  { ...legacyBuild, commit: "unknown" },
  { ...legacyBuild, version: "0.9.6-beta.2" },
])("checks the build before writing to an empty Bridge reporting %j", async (build) => {
  const { result, reads, writes } = await deploy({ build });
  expect(writes).toEqual([]);
  expect(reads).toEqual([`GET ${skins}`, "GET /api/v1/info"]);
  expect(result.code).toBe(1);
  expect(result.stdout).not.toContain("Packaging");
});

test.each(["0o000", "0o022", "0o077"])(
  "keeps a private archive owner-only under umask %s",
  async (mask) => {
    const { cwd, result } = await deploy({
      mask,
      prepare: (dir) => writeFile(path.join(dir, "espresso-cockpit.zip"), "old", { mode: 0o600 }),
    });
    expect(result.code, result.stderr).toBe(0);
    expect((await stat(path.join(cwd, "espresso-cockpit.zip"))).mode & 0o777).toBe(0o600);
  },
);

test.each([
  ["hard link", link],
  ["symlink", symlink],
])("replaces an archive %s without modifying its target", async (_, makeLink) => {
  const { cwd, result } = await deploy({
    async prepare(dir) {
      const target = path.join(dir, "unrelated");
      await writeFile(target, "untouched", { mode: 0o400 });
      await makeLink(target, path.join(dir, "espresso-cockpit.zip"));
    },
  });
  expect(result.code, result.stderr).toBe(0);
  const target = path.join(cwd, "unrelated");
  expect(await readFile(target, "utf8")).toBe("untouched");
  expect((await stat(target)).mode & 0o777).toBe(0o400);
  expect((await lstat(path.join(cwd, "espresso-cockpit.zip"))).isFile()).toBe(true);
});

test("keeps the last archive and sends no writes if zip fails mid-build", async () => {
  const { cwd, result, reads, writes } = await deploy({
    failZip: true,
    async prepare(dir) {
      await writeFile(path.join(dir, "espresso-cockpit.zip"), "previous", { mode: 0o600 });
      await writeFile(path.join(dir, "zip"), "#!/bin/sh\necho partial\nexit 9\n", { mode: 0o700 });
    },
  });
  expect(result.code).toBe(1);
  expect(reads).toEqual([`GET ${skins}`]);
  expect(writes).toEqual([]);
  expect(await readFile(path.join(cwd, "espresso-cockpit.zip"), "utf8")).toBe("previous");
  expect((await readdir(cwd)).sort()).toEqual(["dist", "espresso-cockpit.zip", "scripts", "zip"]);
});

test("stages provisioning privately without writing through an existing link", async () => {
  const { cwd, result } = await deploy({
    mask: "0o022",
    provision: true,
    async prepare(dir) {
      const target = path.join(dir, "unrelated");
      await writeFile(target, "untouched");
      await symlink(target, path.join(dir, "dist/shot-analysis-provision.json"));
    },
  });
  expect(result.code, result.stderr).toBe(0);
  expect(await readFile(path.join(cwd, "unrelated"), "utf8")).toBe("untouched");
  const provision = path.join(cwd, "dist/shot-analysis-provision.json");
  expect((await lstat(provision)).mode & 0o777).toBe(0o600);
  expect(JSON.parse(await readFile(provision, "utf8")).apiKey).toBe("fictional-key");
});

test("serves the current build on successive installs with equal file sizes and times", async () => {
  const { cwd, result, runInstaller, writes } = await deploy({ page: "build A" });
  const manifest = path.join(cwd, "dist/manifest.json");
  const checksum = async (name) =>
    createHash("sha256")
      .update(await readFile(path.join(cwd, name)))
      .digest("hex");

  async function checkBuild(page, stdout) {
    const received = await checksum("received.zip");
    expect(received).toBe(await checksum("espresso-cockpit.zip"));
    const unpack = async (name) =>
      (await run("unzip", ["-p", "received.zip", name], { cwd })).stdout;
    expect(await unpack("index.html")).toBe(page);
    const stamped = await readFile(manifest, "utf8");
    expect(await unpack("manifest.json")).toBe(stamped);
    const { version } = JSON.parse(stamped);
    expect(version).toMatch(/^0\.1\.4-dev\./);
    expect(stdout).toContain(`Activated version: ${version}`);
    return { received, version };
  }

  expect(result.code, result.stderr).toBe(0);
  const first = await checkBuild("build A", result.stdout);
  await writeFile(manifest, JSON.stringify({ ...prior, version: "0.1.4" }));
  await writePage(cwd, "build B");
  const second = await checkBuild("build B", (await runInstaller()).stdout);
  expect(second.received).not.toBe(first.received);
  expect(second.version).not.toBe(first.version);
  expect(writes).toEqual([install, setDefault, install, setDefault]);
});

test.each(["same URL", "fresh"])("verifies the served build for %s", async (scenario) => {
  const { result, installed, original, selected, webPort } = await deploy(scenario);
  expect(result.code, result.stderr).toBe(0);
  expect(installed.reaMetadata).toEqual(original.reaMetadata);
  expect(installed.version).toMatch(/^0\.1\.4-dev\./);
  expect(selected).toBe(prior.id);
  expect(result.stdout).toContain(`Activated version: ${installed.version}`);
  expect(result.stdout).toContain(`Open on tablet: http://localhost:${webPort}/`);
});

test.each([
  ["gzip", gzipSync],
  ["x-gzip", gzipSync],
  ["deflate", deflateSync],
  ["deflate", deflateRawSync],
  ["br", brotliCompressSync],
  ["gzip, br", (body) => brotliCompressSync(gzipSync(body))],
])("verifies compressed %s replies without repeating writes", async (encoding, encode) => {
  const { result, installed, writes } = await deploy({ encoding, encode });
  expect(result.code, result.stderr).toBe(0);
  expect(writes).toEqual([install, setDefault]);
  expect(result.stdout).toContain(`Activated version: ${installed.version}`);
});

test.each([
  ["identity", (body) => body.padEnd(4 * 1024 * 1024 + 1)],
  ["gzip", (body) => gzipSync(body.padEnd(4 * 1024 * 1024 + 1))],
  ["unknown", (body) => body],
  [
    "gzip, gzip, gzip, gzip, gzip, gzip",
    (body) => {
      for (let layer = 0; layer < 6; layer++) body = gzipSync(body);
      return body;
    },
  ],
  ["gzip", (body) => gzipSync(body).subarray(0, -4)],
])("rejects unsafe %s responses before writing", async (encoding, encode) => {
  const { result, reads, writes } = await deploy({ encoding, encode });
  expect(reads).toEqual([`GET ${skins}`]);
  expect(writes).toEqual([]);
  expect(result.code).toBe(1);
  if (encoding === "unknown") expect(result.stderr).toMatch(/unsupported content-encoding/i);
});

test.each(["denied", "unauthorized", "HTTP error", "invalid list"])(
  "stops after one preflight HTTP response for %s",
  async (scenario) => {
    const { result, reads, writes } = await deploy(scenario);
    expect(result.code).toBe(1);
    expect(reads).toEqual([`GET ${skins}`]);
    expect(writes).toEqual([]);
    if (scenario === "invalid list") expect(result.stderr).toMatch(/invalid skin list/i);
    if (scenario === "unauthorized") expect(result.stderr).toContain("401");
    if (scenario === "denied") {
      expect(result.stderr).toContain("403");
      expect(result.stderr).toContain(refusal.error);
      expect(result.stderr).not.toContain("Check TABLET_GATEWAY_ORIGIN");
    }
  },
);

test.each([
  { manifestId: prior.id },
  { reaMetadata: { manifestId: null } },
  { reaMetadata: { skinId: "copy" } },
  { reaMetadata: { sourceUrl: "http://other.invalid/archive.zip" } },
])("stops after a contradictory default readback %j", async (defaultSkin) => {
  const { result, reads, writes } = await deploy({ defaultSkin });
  expect(writes).toEqual([install, setDefault]);
  expect(reads.at(-1)).toBe(`GET ${skins}/default`);
  expect(result.code).toBe(1);
  expect(result.stderr).toMatch(/check the default/i);
  expect(result.stdout).not.toContain("Activated version:");
});

test.each([
  { reaMetadata: undefined },
  { reaMetadata: null },
  { reaMetadata: { skinId: prior.id } },
])("accepts a legacy default with optional fields omitted %j", async (defaultSkin) => {
  const { result, installed } = await deploy({ defaultSkin });
  expect(result.code, result.stderr).toBe(0);
  expect(result.stdout).toContain(`Activated version: ${installed.version}`);
});

test.each(["lost default response", "stalled default body"])(
  "never repeats the PUT after %s",
  async (scenario) => {
    const { result, writes, selected, cancelled } = await deploy(scenario);
    if (scenario === "stalled default body") {
      expect(result.stderr).toMatch(/timed out/i);
      expect(cancelled).toBe(1);
    }
    expect(result.code).toBe(1);
    expect(selected).toBe(prior.id);
    expect(writes).toEqual([install, setDefault]);
    expect(result.stdout).not.toContain("Activated version:");
  },
  30_000,
);

test.each(["install denied", "lost response", "new installation response", "pending install"])(
  "never repeats an install after %s",
  async (scenario) => {
    const { result, writes } = await deploy(scenario);
    expect(result.code).toBe(1);
    expect(writes).toEqual([`POST ${skins}/install/url`]);
    if (scenario === "new installation response") expect(result.stderr).toMatch(/unsupported/i);
    if (scenario === "install denied") expect(result.stderr).toContain("403");
  },
);

test.each([
  { success: false },
  { success: "true" },
  { success: undefined },
  { url: "http://other.invalid/archive.zip" },
  { url: undefined },
  { id: "copy" },
  { skinId: "copy" },
  { version: prior.version },
  { error: "failed" },
])("never selects the default for an inconsistent install reply %j", async (installReply) => {
  const { result, writes, selected } = await deploy({ installReply });
  expect(writes).toEqual([install]);
  expect(selected).toBe("other");
  expect(result.code).toBe(1);
  expect(result.stdout).not.toContain("Activated version:");
});

test.each([
  ["duplicate ID", []],
  ["nested manifestId", []],
  ["missing source", [install]],
  ["different source", [install]],
  ["duplicate after install", [install]],
  ["shared source", [install]],
  ["malformed sibling", [install]],
  ["wrong metadata ID", [install]],
])("stops on ambiguous inventory for %s", async (scenario, expectedWrites) => {
  const { result, writes, selected } = await deploy(scenario);
  expect(writes).toEqual(expectedWrites);
  expect(selected).toBe("other");
  expect(result.code).toBe(1);
});

test.each(["side by side", "new Bridge without Cockpit", "different installation"])(
  "rejects unsupported installation IDs before packaging on %s",
  async (scenario) => {
    const { result, reads, writes } = await deploy(scenario);
    expect(writes).toEqual([]);
    expect(reads).toEqual([`GET ${skins}`]);
    expect(result.code).toBe(1);
    expect(result.stderr).toMatch(/unsupported.*manifestId/i);
    expect(result.stdout).not.toContain("Packaging");
  },
);

test.each(["changed URL", "busy fresh port", "changed host", "untracked", "URL in use"])(
  "stops before serving or writing for %s",
  async (scenario) => {
    const { result, installed, original, selected, writes } = await deploy(scenario);
    expect(result.code).toBe(1);
    expect(writes).toEqual([]);
    expect(result.stderr).toMatch(/source conflict/i);
    expect(result.stdout).not.toContain("Packaging");
    expect(result.stdout).not.toContain("Activated version:");
    expect(installed).toEqual(original);
    expect(selected).toBe(scenario === "changed URL" ? prior.id : "other");
  },
);

test.each([
  ["stale install", /installed skin/i],
  ["wrong default", /default skin/i],
  ["stale default", /default skin/i],
  ["failed default", /default skin/i],
  ["conflicting default", /default skin/i],
  ["stale manifest", /served skin/i],
  ["wrong manifest", /served skin/i],
  ["stopped", /server/i],
  ["timeout", /timeout|timed out/i],
])(
  "does not report activation for %s",
  async (scenario, reason) => {
    const { result, writes } = await deploy(scenario);
    expect(result.code, result.stdout).toBe(1);
    expect(result.stderr).toMatch(reason);
    expect(result.stdout).not.toContain("Activated version:");
    if (scenario === "stale install") expect(writes).toEqual(["POST " + skins + "/install/url"]);
  },
  20_000,
);
