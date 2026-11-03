import type AppFacade from "#app/Facade";
import type { MigrationEntry } from "#db/migration/declaration";
import migration_plan from "#db/migration/plan";
import migration_store_module, {
  type MigrationStoreConfig,
} from "#db/migration/store";
import E from "#errors";
import is from "@rcompat/is";

export type { MigrationEntry } from "#db/migration/declaration";
export type MigrationStatus = {
  applied: string[];
  applied_heads: string[];
  heads: string[];
  pending: { id: string; name: string; parents: readonly string[] }[];
  status: "clean" | "pending";
};

function migration_config(facade: AppFacade) {
  const config = facade.config("migrations");
  if (is.undefined(config)) throw E.config_missing("migrations");
  return config;
}

async function migration_status_unlocked(
  config: MigrationStoreConfig,
  migrations: MigrationEntry[],
): Promise<MigrationStatus> {
  const Migration = migration_store_module.create(config);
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

async function migration_status(
  facade: AppFacade,
  migrations: MigrationEntry[],
): Promise<MigrationStatus> {
  const config = migration_config(facade);
  const applied = await migration_store_module.read(config);
  const plan = migration_plan(migrations, applied.map(({ id }) => id));
  return {
    ...plan,
    pending: plan.pending.map(({ id, name, parents }) => ({
      id, name, parents,
    })),
  };
}

async function apply_migrations(
  facade: AppFacade,
  migrations: MigrationEntry[],
) {
  const config = migration_config(facade);
  return await migration_store_module.exclusive(config, async () => {
    const status = await migration_status_unlocked(config, migrations);
    const Migration = migration_store_module.create(config);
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
      ...await migration_status_unlocked(config, migrations),
      newly_applied,
    };
  });
}

const production = {
  apply: apply_migrations,
  status: migration_status,
};

export default production;
