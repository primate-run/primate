import build from "@primate/core/build";
import Flags from "@primate/core/Flags";
import cli from "@rcompat/cli";
import runtime from "@rcompat/runtime";
import type Command from "#commands/Command";

function orange(x: unknown) {
  return `\x1b[38;2;255;165;0m${x}\x1b[0m`;
}

const HELP = `Usage: primate build [options]

Options:
  --strict          Fail when a deprecated API is called during the build
  --target <target> Select the build target
  --outdir <path>   Select the output directory
  --log <level>     Select the log level
  --help, -h        Show this help
`;

const command_build: Command = async mode => {
  const production = mode !== "development";
  if (production && (runtime.args.includes("--help") ||
    runtime.args.includes("-h"))) {
    cli.print(HELP);
    return;
  }
  const { name, version } = await runtime.packageJSON(import.meta.dirname);

  cli.print(cli.fg.bold(orange((name.toUpperCase()))), orange(version), "\n\n");
  const root = await runtime.projectRoot();

  const flags = Flags.parse({
    mode: mode,
    target: runtime.flags.try("--target"),
    outdir: runtime.flags.try("--outdir"),
    log: runtime.flags.try("--log"),
  });
  const app = await build(root, flags);
  if (production && runtime.args.includes("--strict") &&
    app.log.deprecations.length > 0) {
    const count = app.log.deprecations.length;
    throw new Error(
      `strict build failed with ${count} deprecation diagnostic${
        count === 1 ? "" : "s"}`,
    );
  }
};

export default command_build;
