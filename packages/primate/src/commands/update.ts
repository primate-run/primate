import cli from "@rcompat/cli";
import env from "@rcompat/env";
import io from "@rcompat/io";
import is from "@rcompat/is";
import runtime from "@rcompat/runtime";
import type Command from "#commands/Command";
import update from "#private/update";
import version from "#private/version";

const command_update: Command = async () => {
  const root = await runtime.projectRoot();
  const installed = await version.installed(root.path);
  const result = await update.load(version.line(installed));
  const color = io.isatty() && is.undefined(env.try("NO_COLOR"));
  const packages = runtime.flags.has("--all")
    ? undefined
    : update.package_names(await runtime.packageJSON(root.path));
  if (runtime.flags.has("--json")) {
    cli.print(JSON.stringify(update.select(result, packages), null, 2), "\n");
    return;
  }
  cli.print(update.render(installed, result, color, packages), "\n");
};

export default command_update;
