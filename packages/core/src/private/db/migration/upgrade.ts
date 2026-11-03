import type DB from "#db/DB";
import E from "#db/errors";
import migration_files from "#db/migration/files";
import declaration from "#db/migration/declaration";
import migration_plan from "#db/migration/plan";
import migration_store, {
  type MigrationStoreConfig,
} from "#db/migration/store";
import key from "#store/key";
import store from "#store";
import cli from "@rcompat/cli";
import type { FileRef } from "@rcompat/fs";
import is from "@rcompat/is";
import runtime from "@rcompat/runtime";
import p from "pema";

const PLAN = ".primate-042-upgrade.json";

export type UpgradeEntry = {
  file: string;
  legacy: number;
  id: string;
  parents: string[];
};

export type UpgradePlan = {
  version: 1;
  entries: UpgradeEntry[];
  ledger?: Array<{
    legacy: number;
    id: string;
    applied: string;
  }>;
  recovery?: {
    table: string;
    token: string;
  };
  completed?: boolean;
};

type UpgradeLedger = NonNullable<UpgradePlan["ledger"]>;

function valid_date(value: string) {
  return !is.nan(new Date(value).getTime());
}

function prepare_upgrade(files: string[]): UpgradePlan {
  const legacy = files
    .filter(file => /^\d+-.*\.[jt]s$/.test(file))
    .map(file => ({ file, legacy: Number.parseInt(file.split("-")[0]) }))
    .toSorted((a, b) => {
      const difference = a.legacy - b.legacy;
      return difference === 0 ? a.file.localeCompare(b.file) : difference;
    });
  const unsafe = legacy.find(entry => !is.safeint(entry.legacy));
  if (is.defined(unsafe)) throw E.migration_legacy_invalid(unsafe.file);
  const duplicate = legacy.find((entry, index) =>
    index > 0 && legacy[index - 1].legacy === entry.legacy,
  );
  if (is.defined(duplicate)) {
    throw E.migration_legacy_duplicate(duplicate.legacy);
  }
  if (legacy.length === 0) throw E.migration_legacy_missing();

  const used = new Set<string>();
  const entries: UpgradeEntry[] = [];
  for (const entry of legacy) {
    const previous = entries.at(-1);
    const id = declaration.generate_id(used);
    used.add(id);
    entries.push({
      ...entry,
      id,
      parents: is.defined(previous) ? [previous.id] : [],
    });
  }
  return { version: 1, entries };
}

function parse_plan(value: unknown): UpgradePlan {
  if (!is.dict(value) || value.version !== 1 || !is.array(value.entries)) {
    throw E.migration_upgrade_plan_invalid();
  }
  const entries: UpgradeEntry[] = [];
  for (const raw of value.entries) {
    if (
      !is.dict(raw) || !is.string(raw.file) || !is.number(raw.legacy) ||
      !is.safeint(raw.legacy) || raw.legacy < 0 ||
      !is.string(raw.id) || !is.array(raw.parents)
    ) {
      throw E.migration_upgrade_plan_invalid();
    }
    const match = /^(\d+)-.*\.[jt]s$/.exec(raw.file);
    if (is.null(match) || Number.parseInt(match[1]) !== raw.legacy) {
      throw E.migration_upgrade_plan_invalid();
    }
    const parsed = declaration.parse({
      id: raw.id,
      parents: raw.parents as string[],
    });
    entries.push({
      file: raw.file,
      legacy: raw.legacy,
      id: parsed.id,
      parents: [...parsed.parents],
    });
  }
  if (
    new Set(entries.map(entry => entry.file)).size !== entries.length ||
    new Set(entries.map(entry => entry.legacy)).size !== entries.length ||
    new Set(entries.map(entry => entry.id)).size !== entries.length
  ) {
    throw E.migration_upgrade_plan_invalid();
  }
  const ordered = entries.toSorted((a, b) => {
    const difference = a.legacy - b.legacy;
    return difference === 0 ? a.file.localeCompare(b.file) : difference;
  });
  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index];
    const previous = entries[index - 1];
    if (entry.file !== ordered[index].file) {
      throw E.migration_upgrade_plan_invalid();
    }
    const expected = is.defined(previous) ? [previous.id] : [];
    if (entry.parents.join(",") !== expected.join(",")) {
      throw E.migration_upgrade_plan_invalid();
    }
  }
  migration_plan(entries.map(entry => ({ ...entry, name: entry.file })), []);

  const plan: UpgradePlan = { version: 1, entries };
  if (is.defined(value.ledger)) {
    if (!is.array(value.ledger)) throw E.migration_upgrade_plan_invalid();
    const by_legacy = new Map(entries.map(entry => [entry.legacy, entry]));
    const ledger: NonNullable<UpgradePlan["ledger"]> = [];
    for (const raw of value.ledger) {
      if (
        !is.dict(raw) || !is.number(raw.legacy) ||
        !is.int(raw.legacy) || !is.string(raw.id) ||
        !is.string(raw.applied) || !valid_date(raw.applied)
      ) {
        throw E.migration_upgrade_plan_invalid();
      }
      const entry = by_legacy.get(raw.legacy);
      if (is.undefined(entry) || entry.id !== raw.id) {
        throw E.migration_upgrade_plan_invalid();
      }
      ledger.push({ legacy: raw.legacy, id: raw.id, applied: raw.applied });
    }
    if (
      new Set(ledger.map(row => row.legacy)).size !== ledger.length ||
      new Set(ledger.map(row => row.id)).size !== ledger.length
    ) {
      throw E.migration_upgrade_plan_invalid();
    }
    migration_plan(
      entries.map(entry => ({ ...entry, name: entry.file })),
      ledger.map(row => row.id),
    );
    plan.ledger = ledger;
  }
  if (is.defined(value.recovery)) {
    if (
      !is.dict(value.recovery) || !is.string(value.recovery.table) ||
      !is.string(value.recovery.token) || value.recovery.table.length === 0 ||
      value.recovery.token.length === 0 || !is.defined(plan.ledger)
    ) {
      throw E.migration_upgrade_plan_invalid();
    }
    plan.recovery = {
      table: value.recovery.table,
      token: value.recovery.token,
    };
  }
  if (value.completed === true) plan.completed = true;
  return plan;
}

async function read_plan(file: FileRef) {
  return parse_plan(JSON.parse(await file.text()));
}

function print_plan(plan: UpgradePlan) {
  for (const entry of plan.entries) {
    const parents = entry.parents.length === 0
      ? "[]"
      : `[${entry.parents.join(", ")}]`;
    cli.print(`${entry.file} -> ${entry.id}  parents: ${parents}\n`);
  }
}

async function validate_declarations(dir: FileRef, plan: UpgradePlan) {
  const migrations = await migration_files(dir);
  migration_plan(migrations, []);
  const by_name = new Map(migrations.map(entry => [entry.name, entry]));

  if (migrations.length !== plan.entries.length) {
    throw E.migration_upgrade_declarations_mismatch();
  }
  for (const expected of plan.entries) {
    const actual = by_name.get(expected.file);
    if (
      is.undefined(actual) || actual.id !== expected.id ||
      actual.parents.join(",") !== expected.parents.join(",")
    ) {
      throw E.migration_upgrade_declaration_mismatch(expected.file);
    }
  }
}

function legacy_store(table: string, db: DB) {
  return store({
    table,
    db,
    schema: {
      id: key.primary(p.u16, { generate: false }),
      applied: p.date,
    },
  });
}

function same_snapshot(actual: UpgradeLedger, expected: UpgradeLedger) {
  if (actual.length !== expected.length) return false;
  const expected_by_id = new Map(expected.map(row => [row.id, row]));
  return actual.every(row => {
    const saved = expected_by_id.get(row.id);
    return is.defined(saved) && saved.legacy === row.legacy &&
      saved.applied === row.applied;
  });
}

function converted_matches(
  rows: Array<{ id: string; applied: Date }>,
  expected: UpgradeLedger,
  complete = false,
) {
  if (complete && rows.length !== expected.length) return false;
  const expected_by_id = new Map(expected.map(row => [row.id, row.applied]));
  return rows.every(row =>
    expected_by_id.get(row.id) === row.applied.toISOString());
}

async function snapshot_ledger(
  plan_file: FileRef,
  plan: UpgradePlan,
  config: MigrationStoreConfig,
) {
  const { db, table } = config;
  const recovery = await migration_store.upgrade_recovery(config);
  const recovering = is.defined(recovery) &&
    plan.recovery?.table === table &&
    plan.recovery.token === recovery.owner;
  if (is.defined(recovery) && !recovering) {
    throw E.migration_upgrade_recovery_mismatch(`${table}__primate_lock`);
  }

  const schema = await db.schema.introspect(table, "id");
  const empty_schema = !is.null(schema) && Object.keys(schema).length === 0;
  if (empty_schema) {
    const count = await db.read({
      table,
      pk: null,
      generate_pk: false,
      types: {},
    }, { count: true, where: {} });
    if (count > 0) throw E.migration_upgrade_ledger_schema();
  }
  if (is.null(schema) || empty_schema) {
    if (recovering && is.defined(plan.ledger)) {
      return { already: false, ledger: plan.ledger, token: recovery.owner };
    }
    const token = crypto.randomUUID();
    plan.ledger = [];
    plan.recovery = { table, token };
    delete plan.completed;
    await plan_file.writeJSON(plan);
    await migration_store.begin_upgrade_recovery(config, token);
    return { already: false, ledger: plan.ledger, token };
  }
  const id_types = Object.hasOwn(schema, "id") ? schema.id : [];
  if (id_types.length === 0) throw E.migration_upgrade_ledger_schema();
  if (id_types.includes("string")) {
    if (recovering && is.defined(plan.ledger)) {
      return { already: false, ledger: plan.ledger, token: recovery.owner };
    }
    const MigrationStore = migration_store.create(config);
    const rows = await MigrationStore.find({ sort: { id: "asc" } });
    const by_id = new Map(plan.entries.map(entry => [entry.id, entry]));
    const ledger = rows.map(row => {
      const entry = by_id.get(row.id);
      if (is.undefined(entry)) throw E.migration_applied_unknown(row.id);
      return {
        legacy: entry.legacy,
        id: row.id,
        applied: row.applied.toISOString(),
      };
    });
    migration_plan(
      plan.entries.map(entry => ({ ...entry, name: entry.file })),
      ledger.map(row => row.id),
    );
    plan.ledger = ledger;
    return { already: true, ledger, token: undefined };
  }
  if (!id_types.some(type => ["u8", "u16", "u32"].includes(type))) {
    throw E.migration_upgrade_ledger_type(id_types.join(", "));
  }

  const Legacy = legacy_store(table, db);
  const rows = await Legacy.find({ sort: { id: "asc" } });
  const by_legacy = new Map(plan.entries.map(entry => [entry.legacy, entry]));
  const ledger = rows.map(row => {
    const entry = by_legacy.get(row.id);
    if (is.undefined(entry)) throw E.migration_upgrade_ledger_unknown(row.id);
    return {
      legacy: row.id,
      id: entry.id,
      applied: row.applied.toISOString(),
    };
  });
  migration_plan(
    plan.entries.map(entry => ({ ...entry, name: entry.file })),
    ledger.map(row => row.id),
  );
  if (recovering && is.defined(plan.ledger)) {
    if (!same_snapshot(ledger, plan.ledger)) {
      throw E.migration_upgrade_ledger_snapshot_mismatch();
    }
    return { already: false, ledger: plan.ledger, token: recovery.owner };
  }
  const token = crypto.randomUUID();
  plan.ledger = ledger;
  plan.recovery = { table, token };
  delete plan.completed;
  await plan_file.writeJSON(plan);
  await migration_store.begin_upgrade_recovery(config, token);
  return { already: false, ledger: plan.ledger, token };
}

async function convert_ledger(
  plan_file: FileRef,
  plan: UpgradePlan,
  configured?: MigrationStoreConfig,
) {
  const config = configured ?? await migration_store.config();
  migration_store.assert_supported(config);
  const { db, table } = config;
  try {
    return await migration_store.exclusive(config, async () => {
      const snapshot = await snapshot_ledger(plan_file, plan, config);
      const { ledger } = snapshot;
      const schema = await db.schema.introspect(table, "id");
      const string_id = !is.null(schema) && Object.hasOwn(schema, "id") &&
        schema.id.includes("string");
      if (!is.null(schema) && !string_id) {
        await db.schema.delete(table);
      }

      const MigrationStore = migration_store.create(config);
      await MigrationStore.create();
      const current = await MigrationStore.find();
      if (!converted_matches(current, ledger)) {
        throw E.migration_upgrade_ledger_verify();
      }
      const existing = new Set(current.map(row => row.id));
      for (const row of ledger) {
        if (!existing.has(row.id)) {
          await MigrationStore.insert({
            id: row.id,
            applied: new Date(row.applied),
          });
        }
      }
      const converted = await MigrationStore.find();
      if (!converted_matches(converted, ledger, true)) {
        throw E.migration_upgrade_ledger_verify();
      }
      plan.completed = true;
      await plan_file.writeJSON(plan);
      if (is.defined(snapshot.token)) {
        await migration_store.finish_upgrade_recovery(config, snapshot.token);
      }
      return snapshot.already;
    }, true);
  } finally {
    await db.close();
  }
}

async function upgrade_migrations(confirm = false) {
  const config = await migration_store.config();
  const root = await runtime.projectRoot();
  const dir = root.join("migrations");
  if (!await dir.exists()) throw E.migration_directory_missing();
  const plan_file = dir.join(PLAN);

  if (!await plan_file.exists()) {
    const files = await dir.files({
      filter: file => /^\d+-.*\.[jt]s$/.test(file.name),
    });
    const plan = upgrade_migrations.prepare(files.map(file => file.name));
    await plan_file.writeJSON(plan);
    print_plan(plan);
    cli.print(`\nSaved ${PLAN}. Wrap each migration with app.migrate using `
      + "the IDs and parents above, then rerun this command.\n");
    runtime.exit();
  }

  const plan = await read_plan(plan_file);
  await validate_declarations(dir, plan);
  if (!confirm) {
    cli.print("Migration declarations match the saved conversion plan.\n\n");
    cli.print("Back up the migration ledger database, then run `primate "
      + "migration upgrade --confirm`. The confirmed step replaces the "
      + "numeric ledger ID column. The saved plan includes a recovery "
      + "snapshot before deletion.\n");
    runtime.exit();
  }

  const already = await upgrade_migrations.convert(plan_file, plan, config);
  cli.print(already
    ? "Migration upgrade already completed.\n"
    : "Converted the migration ledger to revision IDs.\n");
  runtime.exit();
}

upgrade_migrations.convert = convert_ledger;
upgrade_migrations.prepare = prepare_upgrade;

export default upgrade_migrations;
