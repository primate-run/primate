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
      let generation = 0;
      build.onStart(() => {
        generation++;
      });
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
        const output = await loader.onLoad(file, {
          build: { generation, id: app.id },
        });
        const contents = is.string(output) ? output : output.contents;
        const loaderWatchFiles = is.string(output)
          ? []
          : output.watchFiles ?? [];
        const watchDirs = is.string(output) ? [] : output.watchDirs ?? [];
        return {
          contents,
          errors: is.string(output)
            ? []
            : output.errors?.map(text => ({ text })),
          loader: extension === ".ts" ? "ts" : "js",
          resolveDir,
          watchDirs,
          watchFiles: [...watchFiles, ...loaderWatchFiles],
        };
      });
    },
  };
}
