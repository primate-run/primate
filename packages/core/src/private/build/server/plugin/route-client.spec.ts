import plugin_route_client from "#build/server/plugin/route-client";
import {
  build,
  type OnLoadResult,
  type Plugin,
  type PluginBuild,
} from "esbuild";
import test from "@rcompat/test";

const isolated_app: Plugin = {
  name: "isolated-app",
  setup(build) {
    build.onResolve({ filter: /^app:route\// }, args => ({
      path: args.path,
      namespace: "app-route",
    }));
    build.onLoad({ filter: /.*/, namespace: "app-route" }, () => ({
      contents: "export default {};",
      loader: "js",
    }));
    build.onResolve({ filter: /^[^./]/ }, args => ({
      errors: [{ text: `undeclared application dependency: ${args.path}` }],
    }));
  },
};

test.case("generated route clients have no app dependencies", async assert => {
  let load:
    | ((args: { path: string }) => Promise<{ contents?: string }>)
    | undefined;
  const mock = {
    onResolve() {},
    onLoad(
      _: unknown,
      callback: (args: { path: string }) => Promise<OnLoadResult>,
    ) {
      load = callback as never;
    },
  } as unknown as PluginBuild;
  plugin_route_client({ root: { path: "/" } } as never).setup!(mock);
  const generated = await load!({ path: "test" });

  const result = await build({
    bundle: true,
    plugins: [isolated_app],
    stdin: {
      contents: generated.contents!,
      loader: "js",
    },
    write: false,
  });

  assert(result.errors).equals([]);
});
