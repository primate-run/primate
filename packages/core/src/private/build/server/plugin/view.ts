import type BuildApp from "#build/App";
import fs from "@rcompat/fs";
import type { Plugin } from "esbuild";
import is from "@rcompat/is";

export default function plugin_server_view(app: BuildApp): Plugin {
  return {
    name: "primate/server/view",
    setup(build) {
      let generation = 0;
      build.onStart(() => {
        generation++;
      });
      build.onResolve({ filter: /.*/ }, async args => {
        // only care about our wrapped route modules
        if (args.namespace !== "primate-route") return null;

        // avoid recursion when we call build.resolve ourselves
        if (args.pluginData === "primate-view-inner") return null;

        // let esbuild resolve this import as usual
        const result = await build.resolve(args.path, {
          resolveDir: args.resolveDir,
          kind: args.kind,
          pluginData: "primate-view-inner",
        });

        // couldn't resolve, don't interfere
        if (result.errors.length > 0 || result.path.length === 0) return null;

        const resolved = fs.ref(result.path);

        // must live under app.path.views (e.g. app/views/...)
        const views_root = app.path.views.path;
        if (!resolved.path.startsWith(views_root + "/")) return null;

        return {
          path: resolved.relativeTo(app.path.views).replace(/^[\\/]/, ""),
          namespace: "primate-view-wrapper",
        };
      });

      build.onLoad({
        filter: /.*/,
        namespace: "primate-view-wrapper",
      }, async args => {
        const name = args.path;

        return {
          contents: `export default ${JSON.stringify(name)};`,
          loader: "js",
          resolveDir: app.path.views.path,
        };
      });

      build.onResolve({ filter: /^view:/ }, async args => {
        const name = args.path.slice("view:".length);

        for (const ext of app.extensions("bundler")) {
          const file = app.path.views.join(`${name}${ext}`);
          if (await file.exists()) {
            return { path: file.path, namespace: "primate-component-source" };
          }
        }

        return null;
      });

      build.onResolve({ filter: /^page:/ }, async args => {
        const name = args.path.slice("page:".length);
        const file = app.path.routes.join(name);
        if (await file.exists()) {
          return { path: file.path, namespace: "primate-component-source" };
        }
        return null;
      });

      build.onLoad({
        filter: /.*/,
        namespace: "primate-component-source",
      }, async args => {
        const file = fs.ref(args.path);
        const loader = app.load(file);
        if (is.undefined(loader)) return null;
        const output = await loader.onLoad(file, {
          build: { generation, id: app.id },
        });

        return {
          contents: is.string(output) ? output : output.contents,
          errors: is.string(output)
            ? []
            : output.errors?.map(text => ({ text })),
          loader: "js",
          resolveDir: file.directory.path,
          watchDirs: is.string(output) ? [] : output.watchDirs,
          watchFiles: [file.path, ...(is.string(output)
            ? []
            : output.watchFiles ?? [])],
        };
      });
    },
  };
}
