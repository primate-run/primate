import fs from "@rcompat/fs";
import runtime from "@rcompat/runtime";
import type Command from "#commands/Command";

const load = async () => {
  try {
    return await runtime.projectRoot();
  } catch {
    return fs.resolve();
  }
};

const command_serve: Command = async () => {
  const outdir = runtime.flags.try("--outdir") ?? "build";
  return (await load()).join(`./${outdir}/server.js`).import();
};

// serve from build directory
export default command_serve;
