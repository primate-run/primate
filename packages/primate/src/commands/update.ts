import cli from "@rcompat/cli";
import runtime from "@rcompat/runtime";
import type Command from "#commands/Command";
import update from "#private/update";
import version from "#private/version";

const command_update: Command = async () => {
  const root = await runtime.projectRoot();
  const installed = await version.installed(root.path);
  const result = await update.load(version.line(installed));
  cli.print(update.render(installed, result), "\n");
};

export default command_update;
