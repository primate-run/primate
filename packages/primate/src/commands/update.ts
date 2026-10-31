import cli from "@rcompat/cli";
import runtime from "@rcompat/runtime";
import type Command from "#commands/Command";
import guide from "#commands/update-guide";
import version from "#commands/update-version";

const command_update: Command = async () => {
  const root = await runtime.projectRoot();
  const installed = await version.installed(root.path);
  const metadata = await guide.load();
  cli.print(guide.render(installed, guide.select(metadata, installed)), "\n");
};

export default command_update;
