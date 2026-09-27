import migration_files from "#db/migrate/files";
import migration_plan from "#db/migrate/plan";
import store from "#db/migrate/store";
import cli from "@rcompat/cli";
import runtime from "@rcompat/runtime";

export default async function status_migration() {
  const root = await runtime.projectRoot();
  const migrations_dir = root.join("migrations");

  const Migration = await store();
  await Migration.create();

  const applied = await Migration.find({ sort: { id: "desc" } });

  const files = await (async () => {
    if (!await migrations_dir.exists()) return [];
    return migration_files(migrations_dir);
  })();

  const { pending } = migration_plan(files, applied.map(({ id }) => id));
  const last_applied = applied.slice(0, 3).toReversed();

  for (const { id, applied: date } of last_applied) {
    const file = files.find(f => f.id === id);
    cli.print(`${cli.fg.green("Applied")} ${file?.name ?? "unknown"} (${date.toISOString()})\n`);
  }

  if (last_applied.length > 0 && pending.length > 0) {
    cli.print("---\n");
  }

  for (const { name } of pending) {
    cli.print(`${cli.fg.yellow("Pending")} ${cli.fg.bold(name)}\n`);
  }

  if (last_applied.length === 0 && pending.length === 0) {
    cli.print("No migrations found.\n");
  }

  runtime.exit();
}
