import type BuildApp from "#build/App";
import type { Plugin } from "esbuild";

export default function plugin_client_config(app: BuildApp): Plugin {
  return {
    name: "primate/client/config",
    setup(build) {
      build.onResolve({
        filter: /(?:^|\/)config\/app(?:\.[jt]s)?$/,
      }, args => ({
        namespace: "primate-client-config",
        path: args.path,
      }));

      build.onLoad({
        filter: /.*/,
        namespace: "primate-client-config",
      }, () => ({
        contents: `
          import config from "primate/config";
          export default config(${JSON.stringify({
            i18n: app.config("i18n"),
          })});
        `,
        loader: "js",
        resolveDir: app.root.path,
      }));
    },
  };
}
