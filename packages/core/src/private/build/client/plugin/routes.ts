import type BuildApp from "#build/App";
import intercept from "#build/shared/intercept";
import group from "#route/group";
import fs from "@rcompat/fs";
import runtime from "@rcompat/runtime";
import type { Plugin } from "esbuild";

const core = await runtime.projectRoot(import.meta.dirname);
const internal_client = "primate-internal:route-client";

export default function plugin_client_routes(app: BuildApp): Plugin {
  return {
    name: "primate/client/routes",
    setup(build) {
      build.onResolve({ filter: /^primate-internal:route-client$/ }, () => ({
        namespace: "primate-internal-route-client",
        path: internal_client,
      }));
      build.onLoad({
        filter: /.*/,
        namespace: "primate-internal-route-client",
      }, () => ({
        contents: `
          import client from "#route/client";
          export default client;
        `,
        loader: "js",
        resolveDir: core.path,
      }));

      build.onResolve({ filter: /.*/ }, async args => {
        if (args.pluginData === "primate-client-route-inner") return null;
        if (intercept(args, app.root)) return null;

        const result = await build.resolve(args.path, {
          resolveDir: args.resolveDir,
          kind: args.kind,
          pluginData: "primate-client-route-inner",
        });
        if (result.errors.length > 0 || result.path.length === 0) return null;

        const resolved = fs.ref(result.path);
        if (!resolved.path.startsWith(app.path.routes.path + "/")) return null;

        const rel = app.basename(resolved, app.path.routes);
        return {
          namespace: "primate-client-route",
          path: resolved.path,
          pluginData: { rel },
        };
      });

      build.onLoad({
        filter: /.*/,
        namespace: "primate-client-route",
      }, async args => {
        const file = fs.ref(args.path);
        const rel = (args.pluginData as { rel: string }).rel;
        const pathname = group.route_id(rel);
        const pattern = group.route_pattern(rel);
        return {
          contents: `
            import client from "${internal_client}";
            export default client.hydrate(${JSON.stringify(pathname)},
              ${JSON.stringify(`/${pattern}`)});
          `,
          loader: "js",
          resolveDir: app.root.path,
          watchFiles: [file.path],
        };
      });
    },
  };
}
