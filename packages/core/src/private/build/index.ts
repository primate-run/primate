import facade_symbols from "#app/facade-symbols";
import bundle_app from "#bundle/app/index";
import BuildApp from "#build/App";
import type Config from "#config/Config";
import default_config from "#config/index";
import E from "#errors";
import Flags from "#Flags";
import logger from "#logger";
import dict from "@rcompat/dict";
import type { FileRef } from "@rcompat/fs";
import is from "@rcompat/is";

const no_config = (config?: Config) =>
  is.undefined(config) || dict.empty(config);

async function find_config(root: FileRef): Promise<FileRef | undefined> {
  const ts_config = root.join("config/app.ts");
  if (await ts_config.exists()) return ts_config;
  const js_config = root.join("config/app.js");
  if (await js_config.exists()) return js_config;
};

async function get_config(root: FileRef): Promise<Config> {
  const config_file = await find_config(root);
  if (is.undefined(config_file)) return default_config()[facade_symbols.config];

  try {
    const facade = await bundle_app(root, config_file);
    const imported = facade[facade_symbols.config];
    if (no_config(imported)) throw E.config_file_empty(config_file);

    return imported;
  } catch (error) {
    throw E.config_file_error(config_file, error as Error);
  }
};

async function build(root: FileRef, input: typeof Flags.input) {
  return logger.scope(async () => {
    root = root.normalize();
    const flags = Flags.parse(input);
    const config = await get_config(root);
    const app = await new BuildApp(root, config, flags).init();

    await (app as BuildApp).buildInit();
    return app;
  });
};

export default build;
