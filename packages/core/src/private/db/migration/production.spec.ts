import type AppFacade from "#app/Facade";
import MemoryDB from "#db/MemoryDB";
import migration_entrypoint from "#db/migration/entrypoint";
import {
  apply_migrations,
  type MigrationEntry,
  migration_status,
} from "#db/migration/production";
import test from "@rcompat/test";

function fixture(migrations: MigrationEntry[]) {
  const db = new MemoryDB();
  const facade = {
    config(path: string) {
      if (path === "migrations") return { db, table: "migration" };
    },
  } as AppFacade;
  return { facade, migrations };
}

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

test.case("production migration status reports pending and clean", async assert => {
  const pending = fixture(migrations());
  assert(await migration_status(pending.facade, pending.migrations)).equals({
    applied: [],
    applied_heads: [],
    heads: ["00000002"],
    pending: pending.migrations.map(({ id, name, parents }) => ({
      id, name, parents,
    })),
    status: "pending",
  });

  await apply_migrations(pending.facade, pending.migrations);
  assert((await migration_status(pending.facade, pending.migrations)).status)
    .equals("clean");
});

test.case("production migrations apply in topological order", async assert => {
  const applied: string[] = [];
  const entries = migrations(applied).toReversed();
  const fixture_ = fixture(entries);
  const result = await apply_migrations(fixture_.facade, entries);

  assert(applied).equals(["first", "second"]);
  assert(result.newly_applied).equals([
    { id: "00000001", name: "first.ts" },
    { id: "00000002", name: "second.ts" },
  ]);
  assert(result.status).equals("clean");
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
  const result = await apply_migrations(fixture_.facade, entries);
  assert(result.applied).equals(entries.map(entry => entry.id));
  assert(result.heads).equals(["00000004"]);
});

test.case("duplicate migration IDs fail before applying", async assert => {
  const applied: string[] = [];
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
  }]);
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
  await apply_migrations(fixture_.facade, fixture_.migrations);
  const result = await migration_entrypoint(
    fixture_.facade,
    [],
    ["status", "--json"],
  );
  assert(result.code).equals(1);
  assert(JSON.parse(result.output).error).includes("unknown applied ID");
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
  const result = await migration_entrypoint(fixture_.facade, fixture_.migrations, []);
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
