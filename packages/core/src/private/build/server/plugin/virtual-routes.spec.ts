import type BuildApp from "#build/App";
import plugin_virtual_routes from "#build/server/plugin/virtual-routes";
import fs from "@rcompat/fs";
import test from "@rcompat/test";
import type { OnLoadResult, PluginBuild } from "esbuild";

type Load = () => OnLoadResult | Promise<OnLoadResult>;

test.case("generated routes leave registration private", async assert => {
  const routes = fs.ref("/application/routes");
  const route_file = routes.join("items.ts");
  const app = {
    basename() {
      return "items";
    },
    extensions(type: string) {
      return type === "frontend" ? [] : [".js", ".ts"];
    },
    path: {
      routes: {
        path: routes.path,
        dirs: async () => [],
        files: async () => [route_file],
      },
    },
    root: fs.ref("/application"),
  } as unknown as BuildApp;
  const loads = new Map<string, Load>();
  const mock = {
    onResolve() {},
    onLoad(options: { namespace?: string }, callback: Load) {
      loads.set(options.namespace ?? "", callback);
    },
  } as unknown as PluginBuild;

  plugin_virtual_routes(app).setup!(mock);

  const generated = await loads.get("primate-routes")!();
  const contents = generated.contents as string;
  assert(contents).includes('from "app:route/items"');
  assert(contents).includes('routes.push(["items", route0])');
  assert(contents).not.includes("router.add");
  assert(contents).not.includes("router.setHook");
  assert(contents).not.includes("primate/router");
});
