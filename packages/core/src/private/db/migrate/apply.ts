import E from "#db/errors";
import migration_files from "#db/migrate/files";
import migration_plan from "#db/migrate/plan";
import store from "#db/migrate/store";
import cli from "@rcompat/cli";
import runtime from "@rcompat/runtime";

export default async function apply_migration() {
  const Migration = await store();
  try {
    await Migration.create();
    const applied = await Migration.find({ sort: { id: "desc" } });

    const root = await runtime.projectRoot();
    const migrations_dir = root.join("migrations");
    if (!await migrations_dir.exists()) throw E.migration_directory_missing();

    const files = await migration_files(migrations_dir);
    const { pending } = migration_plan(files, applied.map(({ id }) => id));

    if (pending.length === 0) {
      cli.print("No pending migrations.\n");
    } else {
      for (const { file, id, name } of pending) {
        const { default: migration } = await import(file.path);
        await migration(Migration.db);
        await Migration.insert({ id, applied: new Date() });
        cli.print(`Applied migration ${cli.fg.bold(name)}.\n`);
      }

      const plural = pending.length === 1 ? "" : "s";
      cli.print(`Done. Applied ${pending.length} migration${plural}.\n`);
    }
  } finally {
    await Migration.db.close();
  }
  runtime.exit();
}
