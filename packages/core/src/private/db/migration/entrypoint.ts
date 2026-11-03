import type AppFacade from "#app/Facade";
import production from "#db/migration/production";
import type { MigrationEntry } from "#db/migration/production";
import runtime from "@rcompat/runtime";
import is from "@rcompat/is";

type CommandResult = {
  code: number;
  error: boolean;
  output: string;
};

const message = (error: unknown) =>
  is.error(error) ? error.message : String(error);

async function migration_entrypoint(
  facade: AppFacade,
  migrations: MigrationEntry[],
  args: string[],
): Promise<CommandResult> {
  const json = args.includes("--json");
  const commands = args.filter(arg => !arg.startsWith("--"));
  const command = commands[0];
  const invalid_option = args.some(arg =>
    arg.startsWith("--") && arg !== "--json");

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
      const result = await production.status(facade, migrations);
      const heads = result.heads.join(", ");
      const output = json
        ? JSON.stringify(result)
        : result.status === "clean"
        ? `Migrations clean at ${heads.length === 0 ? "empty" : heads}.`
        : `Pending migrations: ${result.pending.length}; target heads: ${
          result.heads.join(", ")
        }.`;
      return { code: result.status === "clean" ? 0 : 2, error: false, output };
    }

    const result = await production.apply(facade, migrations);
    const heads = result.heads.join(", ");
    const output = json
      ? JSON.stringify(result)
      : result.newly_applied.length === 0
      ? `Migrations clean at ${heads.length === 0 ? "empty" : heads}.`
      : `Applied ${result.newly_applied.length} migration${
        result.newly_applied.length === 1 ? "" : "s"
      }; current heads: ${result.applied_heads.join(", ")}.`;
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

async function run_migration_entrypoint(
  facade: AppFacade,
  migrations: MigrationEntry[],
) {
  let result = await migration_entrypoint(facade, migrations, runtime.args);
  const db = facade.config("migrations")?.db;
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

migration_entrypoint.run = run_migration_entrypoint;

export default migration_entrypoint;
