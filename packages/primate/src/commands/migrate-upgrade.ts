import migrate from "@primate/core/db/migrate";
import runtime from "@rcompat/runtime";
import type Command from "#commands/Command";

const command_migrate_upgrade: Command = async () => {
  await migrate.upgrade(runtime.args.includes("--confirm"));
};

export default command_migrate_upgrade;
