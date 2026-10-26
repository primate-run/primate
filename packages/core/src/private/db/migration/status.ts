import migration_files from "#db/migration/files";
import migration_plan from "#db/migration/plan";
import migration_store from "#db/migration/store";
import cli from "@rcompat/cli";
import runtime from "@rcompat/runtime";

export default async function status_migration() {
  const root = await runtime.projectRoot();
  const migrations_dir = root.join("migrations");

  const config = await migration_store.config();

  await migration_store.exclusive(config, async () => {
    const Migration = migration_store.create(config);
    await Migration.create();

    const applied = await Migration.find({ sort: { applied: "desc" } });

    const files = await (async () => {
      if (!await migrations_dir.exists()) return [];
      return migration_files(migrations_dir);
    })();

    const plan = migration_plan(files, applied.map(({ id }) => id));
    const applied_by_id = new Map(applied.map(row => [row.id, row]));

    for (const id of plan.applied_heads) {
      const date = applied_by_id.get(id)!.applied;
      const file = files.find(f => f.id === id);
      cli.print(`${cli.fg.green("Head")} ${file!.name} (${
        date.toISOString()})\n`);
    }

    if (plan.applied_heads.length > 0 && plan.pending.length > 0) {
      cli.print("---\n");
    }

    for (const { name } of plan.pending) {
      cli.print(`${cli.fg.yellow("Pending")} ${cli.fg.bold(name)}\n`);
    }

    if (plan.applied.length === 0 && plan.pending.length === 0) {
      cli.print("No migrations found.\n");
    }
  });

  runtime.exit();
}
