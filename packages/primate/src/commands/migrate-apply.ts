import migrate from "@primate/core/db/migrate";
import type Command from "#commands/Command";

const command_migrate_apply: Command = async () => {
  await migrate.apply();
};

export default command_migrate_apply;
