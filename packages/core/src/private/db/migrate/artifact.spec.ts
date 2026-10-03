import build from "#build/index";
import fs from "@rcompat/fs";
import test from "@rcompat/test";
import { spawn } from "node:child_process";
import { mkdir, readFile, symlink, writeFile } from "node:fs/promises";

const fixture = fs.ref(import.meta.dirname)
  .join("../../../../test/fixtures/migrate");
const build_path = fixture.join("build");
let prepared: Promise<void> | undefined;

type Result = {
  code: number | null;
  stderr: string;
  stdout: string;
  timed_out: boolean;
};

function run_path(
  file: string,
  args: string[],
  env: Record<string, string>,
  timeout = 2_000,
) {
  return new Promise<Result>(resolve => {
    const child = spawn(process.execPath, [file, ...args], {
      cwd: fixture.path,
      env: { ...process.env, ...env },
    });
    let stdout = "";
    let stderr = "";
    let timed_out = false;
    const timer = setTimeout(() => {
      timed_out = true;
      child.kill("SIGKILL");
    }, timeout);
    child.stdout.on("data", chunk => stdout += chunk);
    child.stderr.on("data", chunk => stderr += chunk);
    child.on("close", code => {
      clearTimeout(timer);
      resolve({ code, stderr, stdout, timed_out });
    });
  });
}

function run(
  file: string,
  args: string[],
  env: Record<string, string>,
  timeout = 2_000,
) {
  return run_path(build_path.join(file).path, args, env, timeout);
}

async function remove(name: string) {
  const file = fixture.join(name);
  if (await file.exists()) await file.remove();
}

test.ended(async () => {
  for (const name of [
    "ahead.db",
    "artifact.db",
    "build-config.db",
    "development-close",
    "development-failure.db",
    "failure.db",
  ]) {
    await remove(name);
  }
  if (await build_path.exists()) await build_path.remove();
});

test.case("development apply closes its database after failure", async (
  assert,
) => {
  const database = fixture.join("development-failure.db");
  const closed = fixture.join("development-close");
  await remove("development-failure.db");
  await remove("development-close");
  const command = fixture
    .join("../../../../primate/src/commands/migrate-apply.ts");
  const source = `import command from ${JSON.stringify(command.path)};
    await command();`;

  const result = await run_path("--experimental-strip-types", [
    "--conditions=@primate/source",
    "--input-type=module",
    "--eval",
    source,
  ], {
    PRIMATE_MIGRATION_TEST_CLOSE_FILE: closed.path,
    PRIMATE_MIGRATION_TEST_DB: database.path,
    PRIMATE_MIGRATION_TEST_FAIL: "1",
    PRIMATE_MIGRATION_TEST_KEEPALIVE: "1",
  });

  assert(result.timed_out).false();
  assert(result.code).equals(1);
  assert(result.stderr.includes("fixture migration failed")).true();
  assert(await closed.exists()).true();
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
    try {
      await build(fixture, { mode: "production" });
    } finally {
      delete process.env.PRIMATE_MIGRATION_TEST_DB;
    }
  })();
  return prepared;
}

test.case("production requires migration before serve", async assert => {
  await remove("artifact.db");
  await prepare();

  assert(await build_path.join("migrate.js").exists()).true();
  assert(await build_path.join("server.js").exists()).true();
  const serve_source = await readFile(
    build_path.join("serve.js").path,
    "utf8",
  );
  assert(serve_source.includes("autoapply")).false();

  const env = {
    PRIMATE_MIGRATION_TEST_DB: "./artifact.db",
    PRIMATE_MIGRATION_TEST_KEEPALIVE: "1",
  };
  const pending = await run("migrate.js", ["status", "--json"], env);
  assert(pending.code).equals(2);
  assert(JSON.parse(pending.stdout).status).equals("pending");

  const blocked = await run("server.js", [], env);
  assert(blocked.code).equals(1);
  assert(blocked.stderr.includes("unapplied migrations")).true();

  const applied = await run("migrate.js", ["apply", "--json"], env);
  assert(applied.timed_out).false();
  assert(applied.code).equals(0);
  assert(JSON.parse(applied.stdout).status).equals("clean");

  const clean = await run("migrate.js", ["status", "--json"], env);
  assert(clean.timed_out).false();
  assert(clean.code).equals(0);
  assert(JSON.parse(clean.stdout).status).equals("clean");

  await remove("artifact.db");
  await remove("build-config.db");
});

test.case("production artifact reports an ahead database", async assert => {
  await remove("ahead.db");
  await prepare();
  await writeFile(fixture.join("ahead.db").path, JSON.stringify({
    migration: [1, 2, 3].map(id => ({
      id,
      applied: new Date().toISOString(),
    })),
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

test.case("production artifact exits 1 for command failures", async assert => {
  await remove("failure.db");
  await prepare();
  const env = {
    PRIMATE_MIGRATION_TEST_DB: "./failure.db",
    PRIMATE_MIGRATION_TEST_KEEPALIVE: "1",
  };

  const invalid = await run("migrate.js", [], env);
  assert(invalid.timed_out).false();
  assert(invalid.code).equals(1);

  const connection = await run("migrate.js", ["status", "--json"], {
    ...env,
    PRIMATE_MIGRATION_TEST_CONNECTION_FAIL: "1",
  });
  assert(connection.timed_out).false();
  assert(connection.code).equals(1);
  assert(JSON.parse(connection.stderr).status).equals("error");

  const migration = await run("migrate.js", ["apply", "--json"], {
    ...env,
    PRIMATE_MIGRATION_TEST_FAIL: "1",
  });
  assert(migration.timed_out).false();
  assert(migration.code).equals(1);
  assert(JSON.parse(migration.stderr).status).equals("error");

  await remove("failure.db");
});
