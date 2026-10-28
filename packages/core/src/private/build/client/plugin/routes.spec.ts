import type BuildApp from "#build/App";
import plugin_routes from "#build/client/plugin/routes";
import fs, { type FileRef } from "@rcompat/fs";
import test from "@rcompat/test";
import { build, type Plugin } from "esbuild";

const fixture = fs.ref(`/tmp/opencode/primate-client-route-${process.pid}`);

const primate_route: Plugin = {
  name: "fixture/primate-route",
  setup(build) {
    build.onResolve({ filter: /^primate\/route$/ }, () => ({
      namespace: "fixture",
      path: "primate/route",
    }));
    build.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
      contents: `
        function route(handlers) {
          return {
            connect(path) { return { handlers, path }; },
          };
        }
        route.with = (options, handler) => ({ options, handler });
        route.connect = path => ({ path });
        export default route;
      `,
    }));
  },
};

test.case("production client excludes server route imports", async assert => {
  if (await fixture.exists()) await fixture.remove();
  await fixture.createDirectory();
  const routes = fixture.join("routes");
  await routes.createDirectory();
  await routes.join("handler.ts").write(`
    import server_only from "../server-only";
    import route from "primate/route";
    export default route({
      get: () => server_only(),
      post: route.with(
        { contentType: "application/json" },
        () => server_only(),
      ),
    });
  `);
  await fixture.join("server-only.ts").write(`
    import transitive from "./transitive";
    export default () => \`SERVER_ONLY_MARKER:\${transitive}\`;
  `);
  await fixture.join("transitive.ts").write(
    `export default "TRANSITIVE_SERVER_ONLY_MARKER";`,
  );
  const app = {
    root: fixture,
    path: { routes },
    basename(file: FileRef) {
      return file.bare().relativeTo(routes);
    },
  } as unknown as BuildApp;
  try {
    const result = await build({
      bundle: true,
      format: "esm",
      metafile: true,
      minify: true,
      platform: "browser",
      plugins: [plugin_routes(app), primate_route],
      stdin: {
        contents: `import client from "./routes/handler";
          console.log(client);`,
        resolveDir: fixture.path,
      },
      write: false,
    });
    const output = result.outputFiles![0].text;
    const inputs = Object.keys(result.metafile!.inputs).join("\n");

    assert(output.includes("SERVER_ONLY_MARKER")).false();
    assert(output.includes("TRANSITIVE_SERVER_ONLY_MARKER")).false();
    assert(inputs.includes("server-only.ts")).false();
    assert(inputs.includes("transitive.ts")).false();
    assert(output.includes("/handler")).true();
  } finally {
    await fixture.remove();
  }
});
