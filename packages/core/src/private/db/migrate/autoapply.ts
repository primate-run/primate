import type AppFacade from "#app/Facade";
import {
  apply_migrations,
  type MigrationEntry,
} from "#db/migrate/production";
import cli from "@rcompat/cli";

export default async function autoapply(
  facade: AppFacade,
  migrations: MigrationEntry[],
) {
  cli.print(
    cli.fg.yellow("[WARN]"),
    " db.migrations.autoapply is deprecated and will be removed in 0.42. ",
    "Apply migrations explicitly with primate migrate:apply ",
    "during development ",
    "or build/migrate.js apply in production.\n",
  );
  const { applied } = await apply_migrations(facade, migrations);
  if (applied.length === 0) {
    cli.print("No pending migrations.\n");
    return;
  }

  for (const { name } of applied) {
    cli.print(`Applied migration ${cli.fg.bold(name)}.\n`);
  }

  const plural = applied.length === 1 ? "" : "s";
  cli.print(`Done. Applied ${applied.length} migration${plural}.\n`);
}
