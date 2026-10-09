import type AppFacade from "#app/Facade";
import declaration, { type MigrationEntry } from "#db/migration/declaration";
import migration_plan from "#db/migration/plan";
import E from "#errors";
import key from "#store/key";
import store from "#store";
import is from "@rcompat/is";
import p from "pema";

export type { MigrationEntry } from "#db/migration/declaration";
export type MigrationStatus = {
  applied: string[];
  applied_heads: string[];
  heads: string[];
  pending: { id: string; name: string; parents: readonly string[] }[];
  status: "clean" | "pending";
};

function migration_store(facade: AppFacade) {
  const config = facade.config("migrations");
  if (is.undefined(config)) throw E.config_missing("migrations");

  return store({
    table: config.table,
    db: config.db,
    schema: {
      id: key.primary(p.string.check(
        id => declaration.ID.test(id),
        "Use 8 lowercase hexadecimal characters",
      ), {
        generate: false,
      }),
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
  const plan = migration_plan(
    migrations,
    applied.map(({ id }) => id),
  );
  return {
    ...plan,
    pending: plan.pending.map(({ id, name, parents }) => ({
      id, name, parents,
    })),
  };
}

export async function apply_migrations(
  facade: AppFacade,
  migrations: MigrationEntry[],
) {
  const status = await migration_status(facade, migrations);
  const Migration = migration_store(facade);
  const newly_applied: { id: string; name: string }[] = [];
  const pending = new Set(status.pending.map(({ id }) => id));
  const by_id = new Map(migrations.map(entry => [entry.id, entry]));
  for (const { id } of status.pending) {
    if (!pending.has(id)) continue;
    const entry = by_id.get(id)!;
    await entry.run?.(Migration.db);
    await Migration.insert({ id, applied: new Date() });
    newly_applied.push({ id, name: entry.name });
  }

  return {
    ...await migration_status(facade, migrations),
    newly_applied,
  };
}
