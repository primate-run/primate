import type BuildApp from "#build/App";
import E from "#errors";
import type { FileRef } from "@rcompat/fs";
import fs from "@rcompat/fs";
import is from "@rcompat/is";
import type { Plugin } from "esbuild";

const empty = "export default {};";

export default function plugin_server_route(app: BuildApp): Plugin {
  const path_routes = app.path.routes;
  return {
    name: "primate/server/route",
    setup(build) {
      build.onResolve({ filter: /^app:route\// }, args => {
        const rel = args.path.slice("app:route/".length);
        return { path: rel, namespace: "primate-route" };
      });
      build.onLoad({ filter: /.*/, namespace: "primate-route" }, async args => {
        const relative = args.path;
        const base = path_routes.join(relative);
        const extensions = app.extensions("bundler");
        let file: FileRef | undefined;
        let extension: string | undefined;
        for (const e of extensions) {
          const candidate = fs.ref(base.path + e);
          if (await candidate.exists()) {
            file = candidate;
            extension = e;
            break;
          }
        }
        if (is.undefined(file)
          || is.undefined(extension)
          || extension.length === 0) {
          throw E.build_missing_route(relative, path_routes);
        }
        const resolveDir = file.directory.path;
        const watchFiles = [file.path];
        const loader = app.load(file);
        if (is.undefined(loader)) {
          return { contents: empty, loader: "js", resolveDir, watchFiles };
        }
        const compiled = await loader.onLoad(file, {
          build: { id: app.id },
        });
        return {
          contents: compiled,
          loader: extension === ".ts" ? "ts" : "js",
          resolveDir,
          watchFiles,
        };
      });
    },
  };
}
