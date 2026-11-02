import build from "#build/index";
import environment from "@rcompat/env";
import fs from "@rcompat/fs";
import io from "@rcompat/io";
import runtime from "@rcompat/runtime";
import test from "@rcompat/test";

const core = await runtime.projectRoot(import.meta.dirname);
const packages = core.directory;
const primate = packages.join("primate");
const core_source = core.join("src");
const core_modules = core.join("node_modules");
const fixture = core.join("test/fixtures/migrate");
const build_path = fixture.join("build");
let prepared: Promise<void> | undefined;

type Result = {
  code: number | null;
  stderr: string;
  stdout: string;
  timed_out: boolean;
};

async function run_path(
  file: string,
  args: string[],
  env: Record<string, string>,
  timeout = 2_000,
  cwd = fixture,
) : Promise<Result> {
  const child = io.spawn(runtime.bin, [file, ...args], {
    cwd: cwd.path,
    env: { ...environment.toJSON(), ...env },
    timeout,
  });
  const [status, stdout, stderr] = await Promise.all([
    child.status,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  return {
    code: status.code,
    stderr,
    stdout,
    timed_out: status.timedOut,
  };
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
    "development-success.db",
    "failure.db",
    "recovery.db",
    "unsupported-development.db",
    "unsupported-production.db",
  ]) {
    await remove(name);
  }
  if (await build_path.exists()) await build_path.remove();
});

function run_development(
  command: "apply" | "status",
  args: string[],
  env: Record<string, string>,
  cwd = fixture,
) {
  const module = primate.join(
    `src/commands/migrate-${command}.ts`,
  );
  const source = `import command from ${JSON.stringify(module.path)};
    await command();`;
  return run_path("--experimental-strip-types", [
    "--conditions=@primate/source",
    "--input-type=module",
    "--eval",
    source,
    ...args,
  ], env, 10_000, cwd);
}

function run_development_upgrade(
  cwd: typeof fixture,
  args: string[],
  env: Record<string, string> = {},
) {
  const command = primate.join(
    "src/commands/migrate-upgrade.ts",
  );
  const source = `import command from ${JSON.stringify(command.path)};
    await command();`;
  return run_path("--experimental-strip-types", [
    "--conditions=@primate/source",
    "--input-type=module",
    "--eval",
    source,
    "--",
    "primate",
    ...args,
  ], { NO_COLOR: "1", ...env }, 10_000, cwd);
}

type UpgradeFixture = {
  app: typeof fixture;
  database: typeof fixture;
  migrations: typeof fixture;
};

async function upgrade_fixture(applied: number): Promise<UpgradeFixture> {
  const app = fs.ref(
    `/tmp/opencode/primate-upgrade-${applied}-${crypto.randomUUID()}`,
  );
  const config = app.join("config/app.ts");
  const database = app.join("migration.db");
  const migrations = app.join("migrations");
  await app.join("config").createDirectory();
  await migrations.createDirectory();
  await app.join("package.json").writeJSON({ type: "module" });
  await app.join("tsconfig.json").writeJSON({ compilerOptions: {} });
  await app.join("node_modules").createLink(
    core_modules.path,
    { targetType: "directory" },
  );

  const core_config = core_source.join("public/config.ts");
  const test_db = fixture.join("config/TestDB.ts");
  await config.write(`
    import config from ${JSON.stringify(core_config.path)};
    import TestDB from ${JSON.stringify(test_db.path)};
    export default config({
      migrations: { table: "migration", db: new TestDB(${JSON.stringify(
        database.path,
      )}) },
    });
  `);
  for (const file of ["1-initialize.ts", "2-finish.js"]) {
    await migrations.join(file).write("export default {};\n");
  }
  const timestamps = [
    "2020-01-01T12:00:00.000Z",
    "2020-01-02T12:00:00.000Z",
  ];
  await database.writeJSON({
    migration: timestamps.slice(0, applied).map((timestamp, index) => ({
      id: index + 1,
      applied: timestamp,
    })),
  });
  return { app, database, migrations };
}

type UpgradePlanFixture = {
  version: 1;
  entries: Array<{
    file: string;
    legacy: number;
    id: string;
    parents: string[];
  }>;
  ledger?: Array<{ legacy: number; id: string; applied: string }>;
  completed?: boolean;
};

async function declare_upgrade(
  upgrade: UpgradeFixture,
  plan: UpgradePlanFixture,
) {
  const config = upgrade.app.join("config/app.ts");
  for (const entry of plan.entries) {
    await upgrade.migrations.join(entry.file).write(`
      import app from ${JSON.stringify(config.path)};
      export default app.migrate(${JSON.stringify({
        id: entry.id,
        parents: entry.parents,
      })});
    `);
  }
}

function run_development_create(
  cwd: typeof fixture,
  name: string,
  env: Record<string, string>,
) {
  const module = core_source.join("private/db/migration/create.ts");
  const source = `import create from ${JSON.stringify(module.path)};
    await create(${JSON.stringify(name)});`;
  return run_path("--experimental-strip-types", [
    "--conditions=@primate/source",
    "--input-type=module",
    "--eval",
    source,
  ], env, 10_000, cwd);
}

test.case("development apply closes its database after failure", async (
  assert,
) => {
  const database = fixture.join("development-failure.db");
  const closed = fixture.join("development-close");
  await remove("development-failure.db");
  await remove("development-close");
  const command = primate.join("src/commands/migrate-apply.ts");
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
  }, 10_000);

  assert(result.timed_out).false();
  assert(result.code).equals(1);
  assert(result.stderr.includes("fixture migration failed")).true();
  assert(await closed.exists()).true();
});

test.case("development status and apply use the DAG", async assert => {
  await remove("development-success.db");
  const env = {
    NO_COLOR: "1",
    PRIMATE_MIGRATION_TEST_DB: "./development-success.db",
  };

  const pending = await run_development("status", [], env);
  assert(pending.code).equals(0);
  assert(pending.stdout).includes("1-create.ts");
  assert(pending.stdout).includes("2-optional-failure.ts");

  const applied = await run_development("apply", [], env);
  assert(applied.code).equals(0);
  assert(applied.stdout).includes("Done. Applied 2 migrations.");

  const reapplied = await run_development("apply", [], env);
  assert(reapplied.code).equals(0);
  assert(reapplied.stdout).includes("No pending migrations.");

  const clean = await run_development("status", [], env);
  assert(clean.code).equals(0);
  assert(clean.stdout).includes("2-optional-failure.ts");

  await remove("development-success.db");
});

test.case("development rejects an unsupported migration database",
  async assert => {
    const database = fixture.join("unsupported-development.db");
    const env = {
      PRIMATE_MIGRATION_TEST_DB: database.path,
      PRIMATE_MIGRATION_TEST_UNSUPPORTED: "1",
    };
    for (const command of ["status", "apply"] as const) {
      const result = await run_development(command, [], env);
      assert(result.code).equals(1);
      assert(result.stderr).includes("JSONDB cannot be used as migrations.db");
    }
    assert(await database.exists()).false();
  });

test.case("development create emits Store-free merge nodes", async assert => {
  const app = fs.ref(`/tmp/opencode/primate-merge-${crypto.randomUUID()}`);
  const config_dir = app.join("config");
  const migrations_dir = app.join("migrations");
  const database = app.join("migration.db");
  await config_dir.createDirectory();
  await migrations_dir.createDirectory();
  await app.join("package.json").writeJSON({ type: "module" });
  await app.join("tsconfig.json").writeJSON({ compilerOptions: {} });
  await app.join("node_modules").createLink(
    core_modules.path,
    { targetType: "directory" },
  );

  const config = config_dir.join("app.ts");
  const test_db = fixture.join("config/TestDB.ts");
  await config.write(`
    import config from ${JSON.stringify(
      core_source.join("public/config.ts").path,
    )};
    import TestDB from ${JSON.stringify(test_db.path)};
    export default config({
      migrations: { table: "migration", db: new TestDB(${JSON.stringify(
        database.path,
      )}) },
    });
  `);
  const unsupported = await run_development_create(app, "blocked", {
    PRIMATE_MIGRATION_TEST_UNSUPPORTED: "1",
  });
  assert(unsupported.code).equals(1);
  assert(unsupported.stderr).includes(
    "JSONDB cannot be used as migrations.db",
  );
  assert(await migrations_dir.join("blocked.ts").exists()).false();
  assert(await database.exists()).false();

  const revisions = [{
    file: "root.ts",
    id: "10000000",
    parents: [],
  }, {
    file: "left.ts",
    id: "20000000",
    parents: ["10000000"],
  }, {
    file: "right.ts",
    id: "30000000",
    parents: ["10000000"],
  }];
  for (const revision of revisions) {
    await migrations_dir.join(revision.file).write(`
      import app from ${JSON.stringify(config.path)};
      export default app.migrate(${JSON.stringify({
        id: revision.id,
        parents: revision.parents,
      })});
    `);
  }
  await database.writeJSON({
    migration: revisions.map(({ id }) => ({
      id,
      applied: new Date().toISOString(),
    })),
  });

  try {
    const env = { NO_COLOR: "1", PRIMATE_MIGRATION_TEST_DB: database.path };
    const missing = await run_development_create(app, "merge", env);
    if (missing.code !== 0) {
      throw new Error(
        missing.stderr.length > 0 ? missing.stderr : missing.stdout,
      );
    }
    assert(missing.code).equals(0);
    const merge = await migrations_dir.join("merge.ts").text();
    assert(merge).includes('parents: ["20000000","30000000"]');
    assert(merge.includes("run(")).false();

    await migrations_dir.join("merge.ts").remove();
    await app.join("stores").createDirectory();
    const empty = await run_development_create(app, "empty merge", env);
    if (empty.code !== 0) {
      throw new Error(empty.stderr.length > 0 ? empty.stderr : empty.stdout);
    }
    assert(empty.code).equals(0);
    const empty_merge = await migrations_dir.join("empty-merge.ts").text();
    assert(empty_merge).includes('parents: ["20000000","30000000"]');
    assert(empty_merge.includes("run(")).false();

    const ts_collision = await run_development_create(app, "empty merge", env);
    assert(ts_collision.code).equals(1);
    assert(ts_collision.stderr).includes("empty-merge.ts already exists");

    await migrations_dir.join("javascript.js").write("");
    const js_collision = await run_development_create(app, "javascript", env);
    assert(js_collision.code).equals(1);
    assert(js_collision.stderr).includes("javascript.js already exists");
    assert(await migrations_dir.join("javascript.ts").exists()).false();
  } finally {
    await app.remove();
  }
});

for (const applied of [1, 2]) {
  const history = applied === 1 ? "partial" : "full";
  test.case(`CLI upgrades a ${history} numbered migration ledger`,
    async assert => {
      const upgrade = await upgrade_fixture(applied);
      const plan_file = upgrade.migrations.join(".primate-042-upgrade.json");
      try {
        const preparation = await run_development_upgrade(upgrade.app, []);
        if (preparation.code !== 0) {
          throw new Error(preparation.stderr.length > 0
            ? preparation.stderr
            : preparation.stdout);
        }
        assert(preparation.code).equals(0);
        assert(preparation.stdout).includes("Saved .primate-042-upgrade.json");

        const stable = await plan_file.text();
        const plan = JSON.parse(stable) as UpgradePlanFixture;
        assert(plan.entries.map(entry => entry.file))
          .equals(["1-initialize.ts", "2-finish.js"]);
        await declare_upgrade(upgrade, plan);

        const validated = await run_development_upgrade(upgrade.app, []);
        assert(validated.code).equals(0);
        assert(validated.stdout).includes("Migration declarations match");
        assert(await plan_file.text()).equals(stable);

        const confirmed = await run_development_upgrade(
          upgrade.app,
          ["--confirm"],
        );
        assert(confirmed.code).equals(0);
        assert(confirmed.stdout).includes("Converted the migration ledger");

        const completed = JSON.parse(
          await plan_file.text(),
        ) as UpgradePlanFixture;
        assert(completed.completed).true();
        assert(completed.ledger?.map(row => row.applied)).equals([
          "2020-01-01T12:00:00.000Z",
          "2020-01-02T12:00:00.000Z",
        ].slice(0, applied));
        const database = JSON.parse(await upgrade.database.text()) as {
          migration: Array<{ id: string; applied: string }>;
        };
        assert(database.migration.map(row => row.id)).equals(
          plan.entries.slice(0, applied).map(entry => entry.id),
        );
        assert(database.migration.map(row => row.applied)).equals(
          completed.ledger?.map(row => row.applied),
        );

        const repeated = await run_development_upgrade(
          upgrade.app,
          ["--confirm"],
        );
        assert(repeated.code).equals(0);
        assert(repeated.stdout).includes("already completed");

        await upgrade.migrations.join(plan.entries[0].file).write(`
          import app from ${JSON.stringify(
            upgrade.app.join("config/app.ts").path,
          )};
          export default app.migrate({ id: "ffffffff", parents: [] });
        `);
        const changed = await run_development_upgrade(
          upgrade.app,
          ["--confirm"],
        );
        assert(changed.code).equals(1);
        assert(changed.stderr).includes("references missing parent");
      } finally {
        await upgrade.app.remove({ recursive: true });
      }
    });
}

for (const failure_index of [0, 1]) {
  test.case(`CLI blocks apply after interrupted restore ${failure_index}`,
    async assert => {
      const upgrade = await upgrade_fixture(2);
      const plan_file = upgrade.migrations.join(".primate-042-upgrade.json");
      try {
        const preparation = await run_development_upgrade(upgrade.app, []);
        if (preparation.code !== 0) {
          throw new Error(preparation.stderr.length > 0
            ? preparation.stderr
            : preparation.stdout);
        }
        assert(preparation.code).equals(0);
        const plan = JSON.parse(await plan_file.text()) as UpgradePlanFixture;
        await declare_upgrade(upgrade, plan);

        const failed = await run_development_upgrade(
          upgrade.app,
          ["--confirm"],
          {
            PRIMATE_MIGRATION_TEST_INSERT_FAIL_ID:
              plan.entries[failure_index].id,
          },
        );
        assert(failed.code).equals(1);
        assert(failed.stderr).includes("fixture migration insert failed");

        const snapshot = JSON.parse(
          await plan_file.text(),
        ) as UpgradePlanFixture;
        assert(snapshot.completed).undefined();
        assert(snapshot.ledger?.map(row => row.applied)).equals([
          "2020-01-01T12:00:00.000Z",
          "2020-01-02T12:00:00.000Z",
        ]);
        const interrupted = JSON.parse(await upgrade.database.text()) as {
          migration: Array<{ id: string; applied: string }>;
        };
        assert(interrupted.migration.map(row => row.id))
          .equals(plan.entries.slice(0, failure_index).map(entry => entry.id));

        for (const command of ["status", "apply"] as const) {
          const blocked = await run_development(
            command,
            [],
            { NO_COLOR: "1" },
            upgrade.app,
          );
          assert(blocked.code).equals(1);
          assert(blocked.stderr).includes("upgrade recovery");
          assert(blocked.stderr)
            .includes("Retry the matching migration upgrade");
        }

        const retried = await run_development_upgrade(
          upgrade.app,
          ["--confirm"],
        );
        if (retried.code !== 0) {
          throw new Error(retried.stderr.length > 0
            ? retried.stderr
            : retried.stdout);
        }
        assert(retried.code).equals(0);
        assert(retried.stdout).includes("Converted the migration ledger");
        const database = JSON.parse(await upgrade.database.text()) as {
          migration: Array<{ id: string; applied: string }>;
        };
        assert(database.migration.map(row => row.id))
          .equals(plan.entries.map(entry => entry.id));
        assert(database.migration.map(row => row.applied))
          .equals(snapshot.ledger?.map(row => row.applied));
        const clean = await run_development(
          "apply",
          [],
          { NO_COLOR: "1" },
          upgrade.app,
        );
        assert(clean.code).equals(0);
        assert(clean.stdout).includes("No pending migrations");
        const completed = JSON.parse(
          await plan_file.text(),
        ) as UpgradePlanFixture;
        assert(completed.completed).true();
      } finally {
        await upgrade.app.remove({ recursive: true });
      }
    });
}

async function link_packages() {
  const modules = fixture.join("node_modules");
  const scope = modules.join("@primate");
  await scope.createDirectory();
  for (const [link, target] of [
    [modules.join("primate"), packages.join("primate")],
    [scope.join("core"), packages.join("core")],
  ]) {
    if (!await link.exists()) {
      await link.createLink(target.path, { targetType: "directory" });
    }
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
  const manifest = JSON.parse(await build_path.join("build.json").text());
  assert(manifest.migration_heads).equals(["a0000002"]);
  const serve_source = await build_path.join("serve.js").text();
  assert(serve_source.includes("autoapply")).false();

  const env = {
    PRIMATE_MIGRATION_TEST_DB: "./artifact.db",
    PRIMATE_MIGRATION_TEST_KEEPALIVE: "1",
  };
  const readonly_env = {
    ...env,
    PRIMATE_MIGRATION_TEST_FAIL: "1",
    PRIMATE_MIGRATION_TEST_READ_ONLY: "1",
  };
  const pending = await run(
    "migrate.js",
    ["status", "--json"],
    readonly_env,
  );
  assert(pending.code).equals(2);
  assert(JSON.parse(pending.stdout).status).equals("pending");
  assert(await fixture.join("artifact.db").exists()).false();

  const blocked = await run("server.js", [], env);
  assert(blocked.code).equals(1);
  assert(blocked.stderr.includes("unapplied migrations")).true();

  const applied = await run("migrate.js", ["apply", "--json"], env);
  assert(applied.timed_out).false();
  assert(applied.code).equals(0);
  assert(JSON.parse(applied.stdout).status).equals("clean");

  const before_status = await fixture.join("artifact.db").text();
  const clean = await run("migrate.js", ["status", "--json"], readonly_env);
  assert(clean.timed_out).false();
  assert(clean.code).equals(0);
  assert(JSON.parse(clean.stdout).status).equals("clean");
  assert(await fixture.join("artifact.db").text()).equals(before_status);

  const reapplied = await run("migrate.js", ["apply", "--json"], env);
  assert(reapplied.code).equals(0);
  assert(JSON.parse(reapplied.stdout).newly_applied).equals([]);

  await remove("artifact.db");
  await remove("build-config.db");
});

test.case("production artifact rejects an unknown applied revision", async (
  assert,
) => {
  await remove("ahead.db");
  await prepare();
  await fixture.join("ahead.db").writeJSON({
    migration: [{
      id: "ffffffff",
      applied: new Date().toISOString(),
    }],
  });
  const env = { PRIMATE_MIGRATION_TEST_DB: "./ahead.db" };

  const status = await run("migrate.js", ["status", "--json"], env);
  assert(status.code).equals(1);
  assert(JSON.parse(status.stderr).error).includes("unknown applied ID");

  const apply = await run("migrate.js", ["apply", "--json"], env);
  assert(apply.code).equals(1);
  assert(JSON.parse(apply.stderr).status).equals("error");

  const server = await run("server.js", [], env);
  assert(server.code).equals(1);
  assert(server.stderr.includes("unknown applied ID")).true();

  await remove("ahead.db");
});

test.case("production status detects recovery without changing it", async (
  assert,
) => {
  await prepare();
  const database = fixture.join("recovery.db");
  const contents = JSON.stringify({
    migration__primate_lock: [{
      id: "upgrade",
      owner: crypto.randomUUID(),
      acquired: new Date().toISOString(),
    }],
  });
  await database.write(contents);
  const before_status = await database.text();

  const status = await run("migrate.js", ["status", "--json"], {
    PRIMATE_MIGRATION_TEST_DB: database.path,
    PRIMATE_MIGRATION_TEST_READ_ONLY: "1",
  });
  assert(status.code).equals(1);
  assert(JSON.parse(status.stderr).error).includes("upgrade recovery");
  assert(await database.text()).equals(before_status);

  await remove("recovery.db");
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

  const retry = await run("migrate.js", ["apply", "--json"], env);
  assert(retry.code).equals(0);
  assert(JSON.parse(retry.stdout).status).equals("clean");

  await remove("failure.db");
});

test.case("production rejects an unsupported migration database",
  async assert => {
    await prepare();
    const database = fixture.join("unsupported-production.db");
    const env = {
      PRIMATE_MIGRATION_TEST_DB: database.path,
      PRIMATE_MIGRATION_TEST_UNSUPPORTED: "1",
    };
    for (const [file, args] of [
      ["migrate.js", ["status", "--json"]],
      ["migrate.js", ["apply", "--json"]],
      ["server.js", []],
    ] as const) {
      const result = await run(file, [...args], env);
      assert(result.code).equals(1);
      assert(result.stderr).includes("JSONDB cannot be used as migrations.db");
    }
    assert(await database.exists()).false();
  });
