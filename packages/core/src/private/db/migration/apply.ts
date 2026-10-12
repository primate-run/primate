import E from "#db/errors";
import migration_files from "#db/migration/files";
import migration_plan from "#db/migration/plan";
import migration_store from "#db/migration/store";
import cli from "@rcompat/cli";
import runtime from "@rcompat/runtime";

export default async function apply_migration() {
  const config = await migration_store.config();
  const Migration = migration_store.create(config);
  try {
    await migration_store.exclusive(config, async () => {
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
        for (const { id, name, run } of pending) {
          await run?.(Migration.db);
          await Migration.insert({ id, applied: new Date() });
          cli.print(`Applied migration ${cli.fg.bold(name)}.\n`);
        }

        const plural = pending.length === 1 ? "" : "s";
        cli.print(`Done. Applied ${pending.length} migration${plural}.\n`);
      }
    });
  } finally {
    await Migration.db.close();
  }
  runtime.exit();
}
