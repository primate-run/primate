import type AppFacade from "#app/Facade";
import {
  apply_migrations,
  type MigrationEntry,
  migration_status,
} from "#db/migrate/production";
import runtime from "@rcompat/runtime";
import is from "@rcompat/is";

type CommandResult = {
  code: number;
  error: boolean;
  output: string;
};

const message = (error: unknown) =>
  is.error(error) ? error.message : String(error);

export default async function migration_entrypoint(
  facade: AppFacade,
  migrations: MigrationEntry[],
  args: string[],
): Promise<CommandResult> {
  const json = args.includes("--json");
  const commands = args.filter(arg => !arg.startsWith("--"));
  const command = commands[0];
  const invalid_option = args.some(arg => arg.startsWith("--") && arg !== "--json");

  if (
    invalid_option || commands.length !== 1 ||
    (command !== "status" && command !== "apply")
  ) {
    const error = "usage: migrate.js <status|apply> [--json]";
    return {
      code: 1,
      error: true,
      output: json ? JSON.stringify({ status: "error", error }) : error,
    };
  }

  try {
    if (command === "status") {
      const result = await migration_status(facade, migrations);
      const output = json
        ? JSON.stringify(result)
        : result.status === "clean"
        ? `Migrations clean at version ${result.current}.`
        : result.status === "pending"
        ? `Pending migrations: ${result.current} -> ${result.target}.`
        : `Database is ahead: ${result.current} > ${result.target}.`;
      return { code: result.status === "clean" ? 0 : 2, error: false, output };
    }

    const result = await apply_migrations(facade, migrations);
    const output = json
      ? JSON.stringify(result)
      : result.applied.length === 0
      ? `Migrations clean at version ${result.current}.`
      : `Applied ${result.applied.length} migration${
        result.applied.length === 1 ? "" : "s"
      }; now at version ${result.current}.`;
    return { code: 0, error: false, output };
  } catch (cause) {
    const error = message(cause);
    return {
      code: 1,
      error: true,
      output: json ? JSON.stringify({ status: "error", error }) : error,
    };
  }
}

export async function run_migration_entrypoint(
  facade: AppFacade,
  migrations: MigrationEntry[],
) {
  let result = await migration_entrypoint(facade, migrations, runtime.args);
  const db = facade.config("db.migrations")?.db;
  if (is.defined(db)) {
    try {
      await db.close();
    } catch {
      const error = "failed to close migration database";
      result = {
        code: 1,
        error: true,
        output: runtime.args.includes("--json")
          ? JSON.stringify({ status: "error", error })
          : error,
      };
    }
  }
  const print = result.error ? console.error : console.log;
  print(result.output);
  runtime.exit(result.code);
}
