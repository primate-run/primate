import type AppFacade from "#app/Facade";
import type DB from "#db/DB";
import db_errors from "#db/errors";
import bundle from "#db/migration/bundle";
import declaration from "#db/migration/declaration";
import E from "#errors";
import key from "#store/key";
import store from "#store";
import is from "@rcompat/is";
import runtime from "@rcompat/runtime";
import p from "pema";

export type MigrationStoreConfig = {
  table: string;
  db: DB;
};

function assert_supported({ db }: MigrationStoreConfig) {
  const capability = db.capabilities?.migrations;
  if (capability?.supported === false) {
    throw db_errors.migration_database_unsupported(capability.name);
  }
}

async function config(): Promise<MigrationStoreConfig> {
  const root = await runtime.projectRoot();
  const { path } = await (async () => {
    const ts = root.join("config", "app.ts");
    if (await ts.exists()) return ts;
    const js = root.join("config", "app.js");
    if (await js.exists()) return js;
    throw E.config_file_missing();
  })();
  const entry = `export { default } from "${path}";`;
  const app: AppFacade = await bundle(root, entry);

  const migrations_config = app.config("migrations");
  if (is.nullish(migrations_config)) throw E.config_missing("migrations");

  const { table, db } = migrations_config;
  const configured = { table, db };
  assert_supported(configured);
  return configured;
}

function create(store_config: MigrationStoreConfig) {
  assert_supported(store_config);
  const { table, db } = store_config;
  return store({
    table,
    db,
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

function create_lock({ table, db }: MigrationStoreConfig) {
  return store({
    table: `${table}__primate_lock`,
    db,
    schema: {
      id: key.primary(p.string, { generate: false }),
      owner: p.string,
      acquired: p.date,
    },
  });
}

const UPGRADE = "upgrade";

async function upgrade_recovery(store_config: MigrationStoreConfig) {
  const Lock = create_lock(store_config);
  await Lock.create();
  return await Lock.try(UPGRADE);
}

async function assert_recovered_readonly(store_config: MigrationStoreConfig) {
  const { db, table } = store_config;
  const lock_table = `${table}__primate_lock`;
  if (is.null(await db.schema.introspect(lock_table, "id"))) return;
  const recovery = await create_lock(store_config).try(UPGRADE);
  if (is.defined(recovery)) {
    throw db_errors.migration_upgrade_recovery_pending(
      lock_table,
      recovery.acquired,
    );
  }
}

async function assert_recovered(store_config: MigrationStoreConfig) {
  const recovery = await upgrade_recovery(store_config);
  if (is.defined(recovery)) {
    throw db_errors.migration_upgrade_recovery_pending(
      `${store_config.table}__primate_lock`,
      recovery.acquired,
    );
  }
}

async function begin_upgrade_recovery(
  store_config: MigrationStoreConfig,
  token: string,
) {
  const Lock = create_lock(store_config);
  await Lock.create();
  const existing = await Lock.try(UPGRADE);
  if (is.defined(existing)) {
    if (existing.owner !== token) {
      throw db_errors.migration_upgrade_recovery_mismatch(Lock.table);
    }
    return;
  }
  await Lock.insert({ id: UPGRADE, owner: token, acquired: new Date() });
}

async function finish_upgrade_recovery(
  store_config: MigrationStoreConfig,
  token: string,
) {
  const Lock = create_lock(store_config);
  await Lock.delete({ where: { id: UPGRADE, owner: token } });
}

async function exclusive<O>(
  store_config: MigrationStoreConfig,
  operation: () => O | Promise<O>,
  recover_upgrade = false,
) {
  assert_supported(store_config);
  const Lock = create_lock(store_config);
  await Lock.create();
  const owner = crypto.randomUUID();
  try {
    await Lock.insert({ id: "apply", owner, acquired: new Date() });
  } catch (error) {
    const active = await Lock.try("apply");
    if (is.defined(active)) {
      throw db_errors.migration_apply_locked(
        store_config.table,
        Lock.table,
        active.acquired,
      );
    }
    throw error;
  }

  try {
    if (!recover_upgrade) await assert_recovered(store_config);
    return await operation();
  } finally {
    await Lock.delete({ where: { id: "apply", owner } });
  }
}

async function read(store_config: MigrationStoreConfig) {
  assert_supported(store_config);
  await assert_recovered_readonly(store_config);
  const { db, table } = store_config;
  if (is.null(await db.schema.introspect(table, "id"))) return [];
  return create(store_config).find({ sort: { id: "desc" } });
}

async function load() {
  return create(await config());
}

const migration_store = {
  assert_supported,
  begin_upgrade_recovery,
  config,
  create,
  exclusive,
  finish_upgrade_recovery,
  load,
  read,
  upgrade_recovery,
};

export default migration_store;
