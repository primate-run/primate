import type AppFacade from "#app/Facade";
import type DB from "#db/DB";
import DBE from "#db/errors";
import migration_plan from "#db/migrate/plan";
import E from "#errors";
import key from "#store/key";
import store from "#store";
import is from "@rcompat/is";
import p from "pema";

export type Migration = (db: DB) => unknown | Promise<unknown>;
export type MigrationEntry = [number, string, Migration];
export type MigrationStatus = {
  current: number;
  target: number;
  pending: { id: number; name: string }[];
  status: "ahead" | "clean" | "pending";
};

function migration_store(facade: AppFacade) {
  const config = facade.config("db.migrations");
  if (is.undefined(config)) throw E.config_missing("db.migrations");

  return store({
    table: config.table,
    db: config.db,
    schema: {
      id: key.primary(p.u16, { generate: false }),
      applied: p.date,
    },
  });
}

export async function migration_status(
  facade: AppFacade,
  migrations: MigrationEntry[],
): Promise<MigrationStatus> {
  const Migration = migration_store(facade);
  await Migration.create();
  const applied = await Migration.find({ sort: { id: "desc" } });
  return migration_plan(
    migrations.map(([id, name]) => ({ id, name })),
    applied.map(({ id }) => id),
  );
}

export async function apply_migrations(
  facade: AppFacade,
  migrations: MigrationEntry[],
) {
  const status = await migration_status(facade, migrations);
  if (status.status === "ahead") {
    throw DBE.migration_ahead(status.current, status.target);
  }

  const Migration = migration_store(facade);
  const applied: { id: number; name: string }[] = [];
  const pending = new Set(status.pending.map(({ id }) => id));
  for (const [id, name, migration] of migrations) {
    if (!pending.has(id)) continue;
    await migration(Migration.db);
    await Migration.insert({ id, applied: new Date() });
    applied.push({ id, name });
  }

  return {
    applied,
    ...await migration_status(facade, migrations),
  };
}
