import { execFile } from "node:child_process";
import { once } from "node:events";
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { expect, onTestFinished, test } from "vitest";

const run = promisify(execFile);
const host = "127.0.0.1";
const prior = { id: "espresso-cockpit", version: "0.1.3" };
const skins = "/api/v1/webui/skins";

async function listen(server) {
  server.listen(0, host);
  await once(server, "listening");
  onTestFinished(() => server.close());
  return server.address().port;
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

  const probe = createServer();
  const port = await listen(probe);
  const sourceUrl = `http://${host}:${port}/espresso-cockpit.zip`;
  const original = { ...prior, reaMetadata: { sourceUrl } };
  let installed = original;
  let selected = scenario === "changed URL" ? prior.id : "other";
  const writes = [];
  const trace = [];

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
      const reply = (body, status = 200) => {
        trace.push(`${route} -> ${status} ${JSON.stringify(body)}`);
        res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
      };
      if (req.method === "GET") {
        if (req.url === skins) return reply([installed]);
        if (req.url === skins + "/default")
          return reply(scenario === "stale default" ? prior : { ...installed, id: selected });
        if (req.url === "/api/v1/webui/server/status")
          return reply({ serving: scenario !== "stopped", port: webPort });
        return reply({}, 404);
      }
      writes.push(route);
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
          return reply({ success: true, url });
        }
        if (route === "PUT " + skins + "/default") {
          if (scenario !== "wrong default") selected = JSON.parse(body).skinId;
          return reply({ success: true });
        }
        return reply({}, 404);
      } catch (error) {
        return reply({ error: String(error) }, 500);
      }
    }),
  );

  if (scenario !== "changed URL") await new Promise((resolve) => probe.close(resolve));
  const result = await run(process.execPath, [script], {
    cwd,
    env: {
      PATH: process.env.PATH,
      TABLET_GATEWAY_ORIGIN: `http://${host}:${gatewayPort}`,
      SKIN_DEPLOY_HOST: host,
      SKIN_DEPLOY_PORT: String(port),
    },
    timeout: 15_000,
  }).then(
    ({ stdout, stderr }) => ({ code: 0, stdout, stderr }),
    (error) => error,
  );
  if (process.env.TRACE_DEPLOY) {
    console.log(
      [
        scenario,
        ...trace,
        result.stdout.trim(),
        result.stderr.trim(),
        `exit ${result.code}, installed ${installed.id}@${installed.version} from ${installed.reaMetadata.sourceUrl}, default ${selected}`,
      ]
        .filter(Boolean)
        .join("\n"),
    );
  }
  return { result, installed, original, selected, writes, webPort };
}

test("updates the same URL and verifies the served build", async () => {
  const { result, installed, original, selected, webPort } = await deploy("same URL");
  expect(result.code, result.stderr).toBe(0);
  expect(installed.reaMetadata).toEqual(original.reaMetadata);
  expect(installed.version).toMatch(/^0\.1\.4-dev\./);
  expect(selected).toBe(prior.id);
  expect(result.stdout).toContain(`Activated version: ${installed.version}`);
  expect(result.stdout).toContain(`Open on tablet: http://localhost:${webPort}/`);
});

test("a busy port changes the URL and refusal preserves the registration and default", async () => {
  const { result, installed, original, selected, writes } = await deploy("changed URL");
  expect(result.code).toBe(1);
  expect(result.stderr).toContain(
    `Already installed from ${original.reaMetadata.sourceUrl}, rejected`,
  );
  expect(result.stdout).not.toContain("Activated version:");
  expect(writes).toEqual(["POST " + skins + "/install/url"]);
  expect(installed).toEqual(original);
  expect(selected).toBe(prior.id);
});

test.each([
  ["stale install", /installed skin/i],
  ["wrong default", /default skin/i],
  ["stale default", /default skin/i],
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
