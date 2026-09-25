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
