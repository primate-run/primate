import build from "#build/index";
import fs from "@rcompat/fs";
import test from "@rcompat/test";
import { spawn } from "node:child_process";
import { mkdir, symlink, writeFile } from "node:fs/promises";
import { type AddressInfo, createServer } from "node:net";

const fixture = fs.ref(import.meta.dirname)
  .join("../../../../test/fixtures/migrate");
const build_path = fixture.join("build");
let prepared: Promise<void> | undefined;

type Result = {
  code: number | null;
  stderr: string;
  stdout: string;
};

function run(file: string, args: string[], env: Record<string, string>) {
  return new Promise<Result>(resolve => {
    const child = spawn(process.execPath, [build_path.join(file).path, ...args], {
      cwd: fixture.path,
      env: { ...process.env, ...env },
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", chunk => stdout += chunk);
    child.stderr.on("data", chunk => stderr += chunk);
    child.on("close", code => resolve({ code, stderr, stdout }));
  });
}

async function remove(name: string) {
  const file = fixture.join(name);
  if (await file.exists()) await file.remove();
}

test.ended(async () => {
  for (const name of [
    "ahead.db",
    "artifact.db",
    "autoapply.db",
    "autoapply-success.db",
    "build-config.db",
  ]) {
    await remove(name);
  }
  if (await build_path.exists()) await build_path.remove();
});

async function link_packages() {
  const modules = fixture.join("node_modules");
  const scope = modules.join("@primate");
  const packages = fixture.join("../../../..");
  await mkdir(scope.path, { recursive: true });
  for (const [link, target] of [
    [modules.join("primate"), packages.join("primate")],
    [scope.join("core"), packages.join("core")],
  ]) {
    if (!await link.exists()) await symlink(target.path, link.path, "dir");
  }
}

function prepare() {
  prepared ??= (async () => {
    await link_packages();
    process.env.PRIMATE_MIGRATION_TEST_DB = "./build-config.db";
    process.env.PRIMATE_MIGRATION_TEST_AUTOAPPLY = "0";
    try {
      await build(fixture, { mode: "production" });
    } finally {
      delete process.env.PRIMATE_MIGRATION_TEST_DB;
      delete process.env.PRIMATE_MIGRATION_TEST_AUTOAPPLY;
    }
  })();
  return prepared;
}

function available_port() {
  return new Promise<number>((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(error => error === undefined ? resolve(port) : reject(error));
    });
  });
}

test.case("production migration artifact applies before serve", async assert => {
  await remove("artifact.db");
  await prepare();

  assert(await build_path.join("migrate.js").exists()).true();
  assert(await build_path.join("server.js").exists()).true();

  const env = { PRIMATE_MIGRATION_TEST_DB: "./artifact.db" };
  const pending = await run("migrate.js", ["status", "--json"], env);
  assert(pending.code).equals(2);
  assert(JSON.parse(pending.stdout).status).equals("pending");

  const blocked = await run("server.js", [], env);
  assert(blocked.code).equals(1);
  assert(blocked.stderr.includes("unapplied migrations")).true();

  const applied = await run("migrate.js", ["apply", "--json"], env);
  assert(applied.code).equals(0);
  assert(JSON.parse(applied.stdout).status).equals("clean");

  const clean = await run("migrate.js", ["status", "--json"], env);
  assert(clean.code).equals(0);
  assert(JSON.parse(clean.stdout).status).equals("clean");

  await remove("artifact.db");
  await remove("build-config.db");
});

test.case("runtime autoapply uses migrations omitted by build setting", async assert => {
  await remove("autoapply.db");
  await prepare();
  const env = {
    PRIMATE_MIGRATION_TEST_AUTOAPPLY: "1",
    PRIMATE_MIGRATION_TEST_DB: "./autoapply.db",
    PRIMATE_MIGRATION_TEST_FAIL: "1",
  };
  const failed = await run("server.js", [], env);

  assert(failed.code).equals(1);
  assert(failed.stderr.includes("fixture migration failed")).true();

  const status = await run("migrate.js", ["status", "--json"], env);
  assert(status.code).equals(2);
  const json = JSON.parse(status.stdout);
  assert(json.current).equals(1);
  assert(json.target).equals(2);

  await remove("autoapply.db");
});

test.case("runtime autoapply applies then starts HTTP", async assert => {
  await remove("autoapply-success.db");
  await prepare();
  const port = await available_port();
  const env = {
    PRIMATE_MIGRATION_TEST_AUTOAPPLY: "1",
    PRIMATE_MIGRATION_TEST_DB: "./autoapply-success.db",
    PRIMATE_MIGRATION_TEST_PORT: String(port),
  };
  const server = spawn(process.execPath, [build_path.join("server.js").path], {
    cwd: fixture.path,
    env: { ...process.env, ...env },
  });
  const closed = new Promise(resolve => server.once("close", resolve));

  let response: Response | undefined;
  try {
    for (let i = 0; i < 100; i++) {
      try {
        response = await fetch(`http://127.0.0.1:${port}`);
        break;
      } catch {
        await new Promise(resolve => setTimeout(resolve, 20));
      }
    }

    assert(response?.status).equals(200);
    assert(await response?.text()).equals("ok");
  } finally {
    if (server.exitCode === null) server.kill("SIGTERM");
    await closed;
  }

  const status = await run("migrate.js", ["status", "--json"], env);
  assert(status.code).equals(0);
  assert(JSON.parse(status.stdout).status).equals("clean");

  await remove("autoapply-success.db");
});

test.case("production artifact reports an ahead database", async assert => {
  await remove("ahead.db");
  await prepare();
  await writeFile(fixture.join("ahead.db").path, JSON.stringify({
    migration: [{ id: 3, applied: new Date().toISOString() }],
  }));
  const env = { PRIMATE_MIGRATION_TEST_DB: "./ahead.db" };

  const status = await run("migrate.js", ["status", "--json"], env);
  assert(status.code).equals(2);
  assert(JSON.parse(status.stdout).status).equals("ahead");

  const apply = await run("migrate.js", ["apply", "--json"], env);
  assert(apply.code).equals(1);
  assert(JSON.parse(apply.stderr).status).equals("error");

  const server = await run("server.js", [], env);
  assert(server.code).equals(1);
  assert(server.stderr.includes("ahead of build version")).true();

  await remove("ahead.db");
});
