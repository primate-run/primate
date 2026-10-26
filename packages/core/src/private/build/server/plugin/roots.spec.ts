import type BuildApp from "#build/App";
import plugin_roots from "#build/server/plugin/roots";
import test from "@rcompat/test";
import type { OnLoadArgs, OnLoadResult, PluginBuild } from "esbuild";

test.case("unregistered roots retain their build diagnostic", assert => {
  let load: ((args: OnLoadArgs) => OnLoadResult) | undefined;
  const mock = {
    onResolve() {},
    onLoad(
      _: unknown,
      callback: (args: OnLoadArgs) => OnLoadResult,
    ) {
      load = callback;
    },
  } as unknown as PluginBuild;
  const app = {
    root: { path: "/application" },
    roots: {},
  } as BuildApp;

  plugin_roots(app).setup!(mock);

  assert(() => load!({ path: "missing" } as OnLoadArgs))
    .throws("no root registered for missing");
});
