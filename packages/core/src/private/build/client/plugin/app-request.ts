import type BuildApp from "#build/App";
import type { Plugin } from "esbuild";
import is from "@rcompat/is";

export default function plugin_client_request(app: BuildApp): Plugin {
  return {
    name: "primate/client/app/request",
    setup(build) {
      build.onResolve({ filter: /^app:request$/ }, ({ importer }) => {
        const frontend = [...app.frontends().entries()]
          .find(([, { extensions }]) =>
            extensions.some(ext => importer.endsWith(ext)));
        return is.defined(frontend)
          ? { namespace: "request", path: frontend[0] }
          : undefined;
      });
      build.onLoad({ filter: /.*/, namespace: "request" }, async ({ path }) => {
        const contents = `export { default } from "@primate/${path}/request";`;
        return { contents, resolveDir: app.root.path };
      });
    },
  };
}
