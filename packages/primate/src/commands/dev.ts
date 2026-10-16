import build from "#commands/build";
import type Command from "#commands/Command";

const command_dev: Command = () => {
  return build("development");
};

export default command_dev;
