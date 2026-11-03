import type AppFacade from "#app/Facade";
import type DB from "#db/DB";
import MemoryDB from "#db/MemoryDB";
import migration_entrypoint from "#db/migration/entrypoint";
import migration_store from "#db/migration/store";
import production from "#db/migration/production";
import type { MigrationEntry } from "#db/migration/production";
import test from "@rcompat/test";

function fixture(migrations: MigrationEntry[], db: DB = new MemoryDB()) {
  const facade = {
    config(path: string) {
      if (path === "migrations") return { db, table: "migration" };
    },
  } as AppFacade;
  return { facade, migrations };
}

test.case("unsupported migration databases fail before ledger or body",
  async assert => {
    class UnsupportedDB extends MemoryDB {
      readonly capabilities = {
        migrations: { supported: false, name: "JSONDB" },
      } as const;
    }
    const db = new UnsupportedDB();
    let runs = 0;
    const entries: MigrationEntry[] = [{
      id: "00000001",
      name: "first.ts",
      parents: [],
      run() {
        runs++;
      },
    }];
    const fixture_ = fixture(entries, db);

    for (const operation of [production.status, production.apply]) {
      let message = "";
      try {
        await operation(fixture_.facade, entries);
      } catch (error) {
        message = (error as Error).message;
      }
      assert(message).includes("JSONDB cannot be used as migrations.db");
    }
    assert(runs).equals(0);
    assert(Object.keys(db.client)).equals([]);
  });

const migrations = (applied: string[] = []): MigrationEntry[] => [{
  id: "00000001",
  name: "first.ts",
  parents: [],
  run: () => applied.push("first"),
}, {
  id: "00000002",
  name: "second.ts",
  parents: ["00000001"],
  run: () => applied.push("second"),
}];

test.case("production migration status reports pending and clean", async (
  assert,
) => {
  const db = new MemoryDB();
  const runs: string[] = [];
  const pending = fixture(migrations(runs), db);
  assert(await production.status(pending.facade, pending.migrations)).equals({
    applied: [],
    applied_heads: [],
    heads: ["00000002"],
    pending: pending.migrations.map(({ id, name, parents }) => ({
      id, name, parents,
    })),
    status: "pending",
  });
  assert(Object.keys(db.client)).equals([]);
  assert(runs).equals([]);

  await production.apply(pending.facade, pending.migrations);
  const before = structuredClone(db.client);
  assert((await production.status(pending.facade, pending.migrations)).status)
    .equals("clean");
  assert(db.client).equals(before);
  assert(runs).equals(["first", "second"]);
});

test.case("production migrations apply in topological order", async assert => {
  const applied: string[] = [];
  const entries = migrations(applied).toReversed();
  const fixture_ = fixture(entries);
  const result = await production.apply(fixture_.facade, entries);

  assert(applied).equals(["first", "second"]);
  assert(result.newly_applied).equals([
    { id: "00000001", name: "first.ts" },
    { id: "00000002", name: "second.ts" },
  ]);
  assert(result.status).equals("clean");
});

test.case("status and apply reject unresolved upgrade recovery", async (
  assert,
) => {
  const applied: string[] = [];
  const entries = migrations(applied);
  const db = new MemoryDB();
  const fixture_ = fixture(entries, db);
  const config = { db, table: "migration" };
  const token = crypto.randomUUID();
  await migration_store.begin_upgrade_recovery(config, token);
  const before_status = structuredClone(db.client);

  let status_message = "";
  try {
    await production.status(fixture_.facade, entries);
  } catch (error) {
    status_message = (error as Error).message;
  }
  assert(status_message).includes("upgrade recovery");
  assert(status_message).includes("Retry the matching migration upgrade");
  assert(db.client).equals(before_status);

  let apply_message = "";
  try {
    await production.apply(fixture_.facade, entries);
  } catch (error) {
    apply_message = (error as Error).message;
  }
  assert(apply_message).includes("upgrade recovery");
  assert(apply_message).includes("Retry the matching migration upgrade");
  assert(applied).equals([]);

  await migration_store.finish_upgrade_recovery(config, token);
  const result = await production.apply(fixture_.facade, entries);
  assert(result.newly_applied.length).equals(2);
  assert(applied).equals(["first", "second"]);
});

test.case("overlapping migration apply runs only one body", async assert => {
  let release!: () => void;
  let entered!: () => void;
  const blocked = new Promise<void>(resolve => { release = resolve; });
  const started = new Promise<void>(resolve => { entered = resolve; });
  let runs = 0;
  const entries: MigrationEntry[] = [{
    id: "00000001",
    name: "first.ts",
    parents: [],
    async run() {
      runs++;
      entered();
      await blocked;
    },
  }];
  const fixture_ = fixture(entries);

  const first = production.apply(fixture_.facade, entries);
  await started;
  let failed = false;
  try {
    await production.apply(fixture_.facade, entries);
  } catch (error) {
    failed = true;
    assert((error as Error).message).includes("is locked since");
  }
  assert(failed).true();
  assert(runs).equals(1);

  release();
  await first;
  const retry = await production.apply(fixture_.facade, entries);
  assert(retry.newly_applied).equals([]);
  assert(runs).equals(1);
});

test.case("failed migration apply releases its claim for retry",
  async assert => {
    let runs = 0;
    const entries: MigrationEntry[] = [{
      id: "00000001",
      name: "first.ts",
      parents: [],
      run() {
        runs++;
        if (runs === 1) throw new Error("migration failed");
      },
    }];
    const fixture_ = fixture(entries);

    let failed = false;
    try {
      await production.apply(fixture_.facade, entries);
    } catch {
      failed = true;
    }
    assert(failed).true();

    const retry = await production.apply(fixture_.facade, entries);
    assert(retry.newly_applied)
      .equals([{ id: "00000001", name: "first.ts" }]);
    assert(runs).equals(2);
  });

test.case("production applies merge-only migrations", async assert => {
  const entries: MigrationEntry[] = [
    { id: "00000001", name: "root.ts", parents: [] },
    { id: "00000002", name: "left.ts", parents: ["00000001"] },
    { id: "00000003", name: "right.ts", parents: ["00000001"] },
    {
      id: "00000004",
      name: "merge.ts",
      parents: ["00000002", "00000003"],
    },
  ];
  const fixture_ = fixture(entries);
  const result = await production.apply(fixture_.facade, entries);
  assert(result.applied).equals(entries.map(entry => entry.id));
  assert(result.heads).equals(["00000004"]);
});

test.case("duplicate migration IDs fail before applying", async assert => {
  const applied: string[] = [];
  const db = new MemoryDB();
  const fixture_ = fixture([{
    id: "00000001",
    name: "first.ts",
    parents: [],
    run: () => applied.push("first"),
  }, {
    id: "00000001",
    name: "second.ts",
    parents: [],
    run: () => applied.push("second"),
  }], db);
  const status = await migration_entrypoint(
    fixture_.facade,
    fixture_.migrations,
    ["status", "--json"],
  );
  assert(status.code).equals(1);
  assert(Object.keys(db.client)).equals([]);

  const result = await migration_entrypoint(
    fixture_.facade,
    fixture_.migrations,
    ["apply", "--json"],
  );

  assert(result.code).equals(1);
  assert(applied).equals([]);
  const error = JSON.parse(result.output).error as string;
  assert(error).includes("first.ts");
  assert(error).includes("second.ts");
});

test.case("unknown applied IDs fail status", async assert => {
  const fixture_ = fixture(migrations());
  await production.apply(fixture_.facade, fixture_.migrations);
  const db = fixture_.facade.config("migrations")!.db as MemoryDB;
  const before = structuredClone(db.client);
  const result = await migration_entrypoint(
    fixture_.facade,
    [],
    ["status", "--json"],
  );
  assert(result.code).equals(1);
  assert(JSON.parse(result.output).error).includes("unknown applied ID");
  assert(db.client).equals(before);
});

test.case("migration entrypoint has stable status exit codes", async assert => {
  const fixture_ = fixture(migrations());
  const pending = await migration_entrypoint(
    fixture_.facade,
    fixture_.migrations,
    ["status", "--json"],
  );
  assert(pending.code).equals(2);
  assert(JSON.parse(pending.output).status).equals("pending");

  const applied = await migration_entrypoint(
    fixture_.facade,
    fixture_.migrations,
    ["apply", "--json"],
  );
  assert(applied.code).equals(0);
  assert(JSON.parse(applied.output).status).equals("clean");

  const clean = await migration_entrypoint(
    fixture_.facade,
    fixture_.migrations,
    ["status", "--json"],
  );
  assert(clean.code).equals(0);
});

test.case("migration entrypoint rejects invalid commands", async assert => {
  const fixture_ = fixture(migrations());
  const result = await migration_entrypoint(
    fixture_.facade,
    fixture_.migrations,
    [],
  );
  const unknown_option = await migration_entrypoint(
    fixture_.facade,
    fixture_.migrations,
    ["status", "--unknown"],
  );

  assert(result.code).equals(1);
  assert(result.error).true();
  assert(result.output).includes("usage:");
  assert(unknown_option.code).equals(1);
});

test.case("migration entrypoint reports migration failures", async assert => {
  const fixture_ = fixture([{
    id: "00000001",
    name: "fail.ts",
    parents: [],
    run() {
      throw new Error("migration failed");
    },
  }]);
  const result = await migration_entrypoint(
    fixture_.facade,
    fixture_.migrations,
    ["apply", "--json"],
  );

  assert(result.code).equals(1);
  assert(result.error).true();
  assert(JSON.parse(result.output)).equals({
    status: "error",
    error: "migration failed",
  });
});
