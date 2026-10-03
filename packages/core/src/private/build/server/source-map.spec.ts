import build from "#build/index";
import fs from "@rcompat/fs";
import test from "@rcompat/test";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdir, readFile, symlink } from "node:fs/promises";
import is from "@rcompat/is";

const fixture = fs.ref(import.meta.dirname)
  .join("../../../../test/fixtures/source-map");
const build_path = fixture.join("build");
const port = 18_000 + process.pid % 10_000;

async function link_packages() {
  const modules = fixture.join("node_modules");
  const scope = modules.join("@primate");
  const packages = fixture.join("../../../..");
  await mkdir(scope.path, { recursive: true });
  for (const [link, target] of [
    [modules.join("external-marker"), fixture.join("external-marker")],
    [modules.join("primate"), packages.join("primate")],
    [modules.join("svelte"), packages.join("svelte/node_modules/svelte")],
    [scope.join("core"), packages.join("core")],
    [scope.join("svelte"), packages.join("svelte")],
  ]) {
    if (!await link.exists()) await symlink(target.path, link.path, "dir");
  }
}

async function request(
  path: string,
  child: ChildProcess,
  stderr: () => string,
) {
  const url = `http://127.0.0.1:${port}${path}`;
  for (let attempt = 0; attempt < 100; attempt++) {
    if (!is.null(child.exitCode)) {
      throw new Error(`production server exited early: ${stderr()}`);
    }
    try {
      return await fetch(url);
    } catch {
      await new Promise(resolve => setTimeout(resolve, 25));
    }
  }
  throw new Error(`production server did not start: ${stderr()}`);
}

test.ended(async () => {
  if (await build_path.exists()) await build_path.remove();
});

test.case("maps private production handler and SSR frames", async assert => {
  await link_packages();
  if (await build_path.exists()) await build_path.remove();
  process.env.PRIMATE_SOURCE_MAP_PORT = String(port);
  try {
    await build(fixture, { mode: "production" });
  } finally {
    delete process.env.PRIMATE_SOURCE_MAP_PORT;
  }

  const map_file = build_path.join("server.js.map");
  assert(await map_file.exists()).true();
  const source_map = JSON.parse(await readFile(map_file.path, "utf8"));
  assert("sourcesContent" in source_map).false();
  assert(source_map.sources.some((source: string) =>
    source === "primate-app:routes/handler.ts")).true();
  assert(source_map.sources.some((source: string) =>
    source.startsWith(fixture.path))).false();
  const server_source = await readFile(
    build_path.join("server.js").path,
    "utf8",
  );
  assert(server_source.includes("sourceMappingURL=server.js.map")).true();
  assert(server_source.includes('from"external-marker"')).true();
  const public_maps = (await build_path.join("client").files({
    recursive: true,
  }))
    .filter(file => file.path.endsWith(".map"));
  assert(public_maps).equals([]);

  const runtime = process.env.PRIMATE_SOURCE_MAP_RUNTIME ?? process.execPath;
  const server = build_path.join("server.js").path;
  const args = runtime.endsWith("deno")
    ? ["run", "--allow-all", server]
    : [server];
  const child = spawn(runtime, args, {
    cwd: fixture.path,
    env: {
      ...process.env,
      PRIMATE_SOURCE_MAP_PORT: String(port),
    },
  });
  let stdout = "";
  let stderr = "";
  child.stdout!.on("data", chunk => stdout += chunk);
  child.stderr!.on("data", chunk => stderr += chunk);

  try {
    assert((await request("/handler", child, () => stderr)).status).equals(500);
    assert((await request("/layout", child, () => stderr)).status).equals(500);
    assert((await request("/ssr", child, () => stderr)).status).equals(500);
    assert((await request("/server.js.map", child, () => stderr)).status)
      .equals(404);
  } finally {
    child.kill("SIGTERM");
  }

  const events = stdout.split("\n")
    .filter(line => line.startsWith("SOURCE_MAP_ERROR "))
    .map(line => JSON.parse(line.slice("SOURCE_MAP_ERROR ".length)));
  assert(events.length).equals(3);
  assert(events[0].phase).equals("handler");
  assert(events[0].frames.some((frame: any) =>
    frame.file === "routes/handler.ts"
    && frame.line === 6
    && frame.column > 0)).true();
  assert(events[1].phase).equals("layout");
  assert(events[1].frames.some((frame: any) =>
    frame.file === "routes/layout/+layout.ts"
    && frame.line === 6
    && frame.column > 0)).true();
  assert(events[2].phase).equals("render");
  assert(events[2].frames.some((frame: any) =>
    frame.file === "views/Fail.svelte"
    && frame.line === 4
    && frame.column > 0)).true();
});
