import type BuildApp from "#build/App";
import runtime from "@rcompat/runtime";
import type { Plugin } from "esbuild";

const root = (await runtime.projectRoot(import.meta.dirname)).path;
const requirer = runtime.toRequire(import.meta.url);

export default function plugin_server_node_imports(_app: BuildApp): Plugin {
  return {
    name: "primate/server/node-imports",
    setup(build) {
      build.onResolve({ filter: /^#/ }, async args => {
        // only touch imports coming from @primate/core sources
        if (
          args.importer.length === 0 ||
          !args.importer.startsWith(root + "/") ||
          args.importer.startsWith(root + "/node_modules/")
        ) {
          return null;
        }

        try {
          const module_path = requirer.resolve(args.path, {
            paths: [root],
          });

          return {
            path: module_path,
            namespace: "file",
          };
        } catch {
          // Leave unresolved private imports to the remaining plugins.
        }

        return null;
      });
    },
  };
}
