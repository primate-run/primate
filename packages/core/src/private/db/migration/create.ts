import type { SchemaDiff } from "#db/DB";
import E from "#db/errors";
import bundle from "#db/migration/bundle";
import migration_files from "#db/migration/files";
import declaration from "#db/migration/declaration";
import migration_plan from "#db/migration/plan";
import migration_store from "#db/migration/store";
import type Types from "#db/Types";
import type Store from "#store/Store";
import cli from "@rcompat/cli";
import runtime from "@rcompat/runtime";
import string from "@rcompat/string";
import is from "@rcompat/is";

type MigrationDiff =
  | { op: "create"; store: Store<any> }
  | { op: "alter"; store: Store<any>; diff: SchemaDiff }
  ;

function generate_migration(
  id: string,
  parents: string[],
  diffs: MigrationDiff[],
): string {
  const lines: string[] = [
    'import app from "@/app";',
    "",
    "export default app.migrate({",
    `  id: ${JSON.stringify(id)},`,
    `  parents: ${JSON.stringify(parents)},`,
  ];

  if (diffs.length === 0) {
    lines.push("});");
    return lines.join("\n");
  }

  lines.push("", "  async run(db) {");

  for (const entry of diffs) {
    if (entry.op === "create") {
      const { store } = entry;
      const types = Object.entries(store.types)
        .map(([k, v]) => `      ${k}: "${v}"`)
        .join(",\n");
      const options = `{ name: "${store.pk}", generate: true }`;
      lines.push(`    await db.schema.create("${store.table}", ${options}, {`);
      lines.push(`${types}`);
      lines.push("    });");
    } else {
      const { store, diff } = entry;
      lines.push(`    await db.schema.alter("${store.table}", {`);
      const added = Object.entries(diff.add)
        .map(([k, v]) => `${k}: "${v}"`).join(", ");
      lines.push(`      add: { ${added} },`);
      lines.push(`      drop: [${diff.drop.map(f => `"${f}"`).join(", ")}],`);
      const renamed = diff.rename
        .map(([from, to]) => `["${from}", "${to}"]`).join(", ");
      lines.push(`      rename: [${renamed}],`);
      lines.push("    });");
    }
  }

  lines.push("  },", "});");
  return lines.join("\n");
}

async function create_migration(desc: string) {
  const root = await runtime.projectRoot();
  const migrations = root.join("migrations");
  const stem = string.toSlug(desc);
  for (const extension of ["ts", "js"]) {
    const candidate = `${stem}.${extension}`;
    if (await migrations.join(candidate).exists()) {
      throw E.migration_file_exists(candidate);
    }
  }
  const filename = `${stem}.ts`;
  const existing_ids = new Set<string>();
  const MigrationStore = await migration_store.load();
  await MigrationStore.create();
  const applied = await MigrationStore.find({ sort: { id: "desc" } });
  const migration_entries = await migrations.exists()
    ? await migration_files(migrations)
    : [];
  for (const file of migration_entries) existing_ids.add(file.id);
  const plan = migration_plan(
    migration_entries,
    applied.map(({ id }) => id),
  );
  if (plan.status === "pending") throw E.unapplied_migrations();
  const parents = plan.heads;

  // discover store files after planning, as merge-only migrations need none
  const stores_dir = root.join("stores");
  const stores_exist = await stores_dir.exists();
  const store_files = stores_exist
    ? await stores_dir.files({
      recursive: true,
      filter: /\.[jt]s$/,
    })
    : [];

  if (store_files.length === 0 && parents.length < 2) {
    if (!stores_exist) throw E.store_directory_missing();
    throw E.store_directory_empty();
  }

  // generate virtual entry
  const entry = store_files.map((f, i) =>
    `import s${i} from "${f.path}";`,
  ).join("\n") + `\nexport default [
    ${store_files.map((_, i) => `s${i}`).join(",\n ")}\n];`;
  const stores: Store<any>[] = await bundle(root, entry);

  const diffs: MigrationDiff[] = [];

  const seen = new Set<symbol>();
  const migration_stores: Store<any>[] = [];
  const names = new Map<string, string[]>();

  for (let i = 0; i < store_files.length; i++) {
    const file = store_files[i];
    const store = stores[i];
    if (!store.migrate) continue;
    if (seen.has(store.id)) continue;
    seen.add(store.id);
    migration_stores.push(store);

    const existing = names.get(store.table) ?? [];
    names.set(store.table, [...existing, file.name]);
  }

  const conflicts = [...names].filter(([, table_files]) =>
    table_files.length > 1,
  );
  if (conflicts.length > 0) {
    const messages = conflicts
      .map(([name, table_files]) =>
        `table "${name}" claimed by: ${table_files.join(", ")}`,
      )
      .join("\n");
    throw E.migration_store_conflict(messages);
  }

  for (const store of migration_stores) {
    const current = await store.db.schema.introspect(store.table, store.pk);

    // table doesn't exist yet, create
    if (is.null(current)) {
      diffs.push({
        op: "create",
        store,
      });
      continue;
    }

    const db_fields = new Set(Object.keys(current));
    const store_fields = new Set(Object.keys(store.types));

    const add: Types = Object.fromEntries(
      [...store_fields]
        .filter(f => !db_fields.has(f))
        .map(f => [f, store.types[f]]),
    );

    const drop = [...db_fields].filter(f => !store_fields.has(f));

    if (Object.keys(add).length === 0 && drop.length === 0) continue;

    diffs.push({
      store,
      op: "alter",
      diff: { add, drop, rename: [] },
    });
  }

  for (const diff_entry of diffs) {
    if (diff_entry.op !== "alter") continue;

    const { diff, store } = diff_entry;
    const current = await store.db.schema.introspect(store.table, store.pk);
    const confirmed_renames: [string, string][] = [];
    const confirmed_drops: string[] = [];

    for (const dropped of diff.drop) {
      const candidates = current![dropped] ?? [];
      const matching_added = Object.entries(diff.add)
        .filter(([, type]) => candidates.includes(type))
        .map(([name]) => name);

      if (matching_added.length === 0) {
        confirmed_drops.push(dropped);
        continue;
      }

      for (const added of matching_added) {
        const d = cli.fg.bold(dropped);
        const a = cli.fg.bold(added);
        const answer = await cli.prompt.text({
          message: `${d} was removed and ${a} was `
            + `added with a compatible type. Rename ${d} → ${a}? (y/N)`,
        });

        if (!cli.prompt.isCancel(answer) && answer.toLowerCase() === "y") {
          confirmed_renames.push([dropped, added]);
          delete diff.add[added];
        } else {
          confirmed_drops.push(dropped);
        }
      }
    }

    diff.rename = confirmed_renames;
    diff.drop = confirmed_drops;
  }

  if (diffs.length === 0 && parents.length < 2) {
    cli.print("No schema changes detected.\n");
    runtime.exit();
  }

  if (!await migrations.exists()) await migrations.createDirectory();

  const id = declaration.generate_id(existing_ids);
  const content = create_migration.generate(id, parents, diffs);
  const destination = migrations.join(filename);
  await destination.write(content);
  cli.print(`Created ${cli.fg.bold(`migrations/${filename}`)}.\n`);
  runtime.exit();
}

create_migration.generate = generate_migration;

export default create_migration;
