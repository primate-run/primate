import type AppFacade from "#app/Facade";
import MemoryDB from "#db/MemoryDB";
import migration_entrypoint from "#db/migrate/entrypoint";
import {
  apply_migrations,
  type MigrationEntry,
  migration_status,
} from "#db/migrate/production";
import test from "@rcompat/test";

function fixture(migrations: MigrationEntry[]) {
  const db = new MemoryDB();
  const facade = {
    config(path: string) {
      if (path === "db.migrations") {
        return { autoapply: false, db, table: "migration" };
      }
    },
  } as AppFacade;
  return { facade, migrations };
}

const migrations = (applied: number[] = []): MigrationEntry[] => [[
  1,
  "1-first.ts",
  () => applied.push(1),
], [
  2,
  "2-second.ts",
  () => applied.push(2),
]];

test.case("production migration status reports pending and clean", async assert => {
  const pending = fixture(migrations());
  assert(await migration_status(pending.facade, pending.migrations)).equals({
    current: 0,
    target: 2,
    pending: [
      { id: 1, name: "1-first.ts" },
      { id: 2, name: "2-second.ts" },
    ],
    status: "pending",
  });

  await apply_migrations(pending.facade, pending.migrations);
  assert((await migration_status(pending.facade, pending.migrations)).status)
    .equals("clean");
});

test.case("production migrations apply in order", async assert => {
  const applied: number[] = [];
  const fixture_ = fixture(migrations(applied));
  const result = await apply_migrations(fixture_.facade, fixture_.migrations);

  assert(applied).equals([1, 2]);
  assert(result.applied).equals([
    { id: 1, name: "1-first.ts" },
    { id: 2, name: "2-second.ts" },
  ]);
  assert(result.status).equals("clean");
});

test.case("duplicate migration IDs fail before applying", async assert => {
  const applied: string[] = [];
  const fixture_ = fixture([[
    48,
    "48-first.ts",
    () => applied.push("first"),
  ], [
    48,
    "48-second.ts",
    () => applied.push("second"),
  ]]);
  const result = await migration_entrypoint(
    fixture_.facade,
    fixture_.migrations,
    ["apply", "--json"],
  );

  assert(result.code).equals(1);
  assert(applied).equals([]);
  const error = JSON.parse(result.output).error as string;
  assert(error.includes("48-first.ts")).true();
  assert(error.includes("48-second.ts")).true();
});

test.case("duplicate migration IDs fail after one was applied", async assert => {
  const initial: MigrationEntry[] = [[48, "48-first.ts", () => undefined]];
  const fixture_ = fixture(initial);
  await apply_migrations(fixture_.facade, initial);

  const result = await migration_entrypoint(fixture_.facade, [
    ...initial,
    [48, "48-second.ts", () => undefined],
  ], ["status", "--json"]);

  assert(result.code).equals(1);
  const error = JSON.parse(result.output).error as string;
  assert(error.includes("48-first.ts")).true();
  assert(error.includes("48-second.ts")).true();
});

test.case("lower unapplied migration fails after a higher ID", async assert => {
  const initial: MigrationEntry[] = [
    [46, "46-first.ts", () => undefined],
    [47, "47-second.ts", () => undefined],
  ];
  const fixture_ = fixture(initial);
  await apply_migrations(fixture_.facade, initial);
  let lower_applied = false;

  const result = await migration_entrypoint(fixture_.facade, [
    [45, "45-late.ts", () => lower_applied = true],
    ...initial,
  ], ["apply", "--json"]);

  assert(result.code).equals(1);
  assert(lower_applied).false();
  const error = JSON.parse(result.output).error as string;
  assert(error.includes("45-late.ts")).true();
  assert(error.includes("47")).true();
});

test.case("production migration status detects an ahead database", async assert => {
  const fixture_ = fixture(migrations());
  await apply_migrations(fixture_.facade, fixture_.migrations);
  const status = await migration_status(fixture_.facade, []);

  assert(status.status).equals("ahead");
  assert(status.current).equals(2);
  assert(status.target).equals(0);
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
  assert(result.output.includes("usage:")).true();
  assert(unknown_option.code).equals(1);
});

test.case("migration entrypoint reports migration failures", async assert => {
  const fixture_ = fixture([[
    1,
    "1-fail.ts",
    () => {
      throw new Error("migration failed");
    },
  ]]);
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
