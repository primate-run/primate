import type BuildApp from "#build/App";
import type { Plugin } from "esbuild";

const prefix = "app:route-group/";

export default function plugin_client_route_group(app: BuildApp): Plugin {
  return {
    name: "primate/client/route-group",
    setup(build) {
      build.onResolve({ filter: /^app:route-group\// }, args => ({
        namespace: "primate-client-route-group",
        path: args.path.slice(prefix.length),
      }));
      build.onLoad(
        { filter: /.*/, namespace: "primate-client-route-group" },
        args => ({
          contents: [...app.frontends({ client: true }).keys()]
            .map(name =>
              `import ${JSON.stringify(`${name}:group:${args.path}`)};`)
            .join("\n"),
          loader: "js",
          resolveDir: app.root.path,
        }),
      );
    },
  };
}
