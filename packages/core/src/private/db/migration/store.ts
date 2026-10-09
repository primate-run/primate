import type AppFacade from "#app/Facade";
import type DB from "#db/DB";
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
  const app: AppFacade = await bundle(entry);

  const migrations_config = app.config("migrations");
  if (is.nullish(migrations_config)) throw E.config_missing("migrations");

  const { table, db } = migrations_config;

  return { table, db };
}

function create({ table, db }: MigrationStoreConfig) {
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

async function load() {
  return create(await config());
}

const migration_store = { config, create, load };

export default migration_store;
