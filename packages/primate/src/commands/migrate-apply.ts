import core from "@primate/core";
import migrate from "@primate/core/db/migrate";
import runtime from "@rcompat/runtime";
import type Command from "./Command.js";

const command_migrate_apply: Command = async () => {
  try {
    await migrate.apply();
  } catch (cause) {
    core.logger("error").error(cause);
    runtime.exit(1);
  }
};

export default command_migrate_apply;
