import cli from "@rcompat/cli";
import build from "./build.js";
import dev from "./dev.js";
import init from "./init.js";
import migrate_apply from "./migrate-apply.js";
import migrate_create from "./migrate-create.js";
import migrate_status from "./migrate-status.js";
import migrate_upgrade from "./migrate-upgrade.js";
import serve from "./serve.js";
import is from "@rcompat/is";

const commands = {
  build,
  dev,
  init,
  serve,
};

const migration = {
  apply: migrate_apply,
  create: migrate_create,
  status: migrate_status,
  upgrade: migrate_upgrade,
};

function unknown(command: string) {
  return () => {
    cli.print(`Unknown command ${cli.fg.dim(command)}\n`);
  };
};

function in_commands(command: string): command is keyof typeof commands {
  return is.defined(Object.keys(commands).find(key =>
    key === command || key.startsWith(command)));
}

export default function run_command(args: string[] = []) {
  const [command = "", action = ""] = args;
  if (command === "") return dev;

  if (command === "migration") {
    if (action in migration) return migration[action as keyof typeof migration];
    return unknown(action === "" ? "migration" : `migration ${action}`);
  }

  if (in_commands(command)) {
    return commands[command];
  }
  return unknown(command);
};
