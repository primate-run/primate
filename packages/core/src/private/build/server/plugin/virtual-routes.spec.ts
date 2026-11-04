import type BuildApp from "#build/App";
import plugin_virtual_routes from "#build/server/plugin/virtual-routes";
import file_router_errors from "#route/file-router-errors";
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
  assert(contents).includes('routes.push(["items", route0,');
  assert(contents).not.includes("router.add");
  assert(contents).not.includes("router.setHook");
  assert(contents).not.includes("primate/router");
});

test.case("route discovery rejects canonical collisions with original sources",
  async assert => {
    const routes = fs.ref("/application/routes");
    let files = ["Route.ts", "route.js"];
    const app = {
      basename(file: { relativeTo(directory: typeof routes): string }) {
        return file.relativeTo(routes).replace(/\.(js|ts|kt)$/u, "");
      },
      extensions(type: string) {
        return type === "frontend" ? [] : [".js", ".ts", ".kt"];
      },
      path: { routes: {
        path: routes.path,
        dirs: async () => [],
        files: async () => files.map(file => routes.join(file)),
      } },
      root: fs.ref("/application"),
    } as unknown as BuildApp;
    let load!: Load;
    plugin_virtual_routes(app).setup!({
      onResolve() {},
      onLoad(_: unknown, callback: Load) { load = callback; },
    } as unknown as PluginBuild);

    for (const sources of [
      ["Route.ts", "route.js"],
      ["Route.ts", "Route.js"],
      ["Route.js", "Route.kt"],
      ["Route.ts", "route/Index.js"],
      ["Dir/Index.ts", "dir/index.js"],
      ["(a)/Route.ts", "(b)/route.js"],
    ]) {
      const messages: string[] = [];
      for (files of [sources, sources.toReversed()]) {
        try {
          await load();
          assert(false).true();
        } catch (error) {
          assert(file_router_errors.Code.route_collision)
            .equals((error as { code: string }).code);
          const message = (error as Error).message;
          for (const source of sources) {
            assert(message.includes(source)).true();
          }
          messages.push(message);
        }
      }
      assert(messages[0]).equals(messages[1]);
    }
  });

test.case("discovery preserves scoped specials and rejects same-scope doubles",
  async assert => {
    const routes = fs.ref("/application/routes");
    let files: string[] = [];
    const app = {
      basename(file: { relativeTo(directory: typeof routes): string }) {
        return file.relativeTo(routes).replace(/\.(js|ts)$/u, "");
      },
      extensions(type: string) {
        return type === "frontend" ? [] : [".js", ".ts"];
      },
      path: { routes: {
        path: routes.path,
        dirs: async () => [],
        files: async () => files.map(file => routes.join(file)),
      } },
      root: fs.ref("/application"),
    } as unknown as BuildApp;
    let load!: Load;
    plugin_virtual_routes(app).setup!({
      onResolve() {},
      onLoad(_: unknown, callback: Load) { load = callback; },
    } as unknown as PluginBuild);

    for (const special of ["hook", "layout", "error"]) {
      files = [
        `+${special}.ts`, `(admin)/+${special}.ts`,
        `(shop)/+${special}.ts`, "(admin)/dashboard.ts",
        "(shop)/cart.ts",
      ];
      const result = await load();
      assert(result.contents as string).includes(`(admin)/+${special}`);

      for (const scope of ["(admin)", "(ADMIN)"]) {
        const duplicates = [
          `(admin)/+${special}.ts`,
          `${scope}/+${special.toUpperCase()}.js`,
        ];
        const messages: string[] = [];
        for (files of [duplicates, duplicates.toReversed()]) {
          try {
            await load();
            assert(false).true();
          } catch (error) {
            assert((error as { code: string }).code)
              .equals(file_router_errors.Code.route_collision);
            for (const source of duplicates) {
              assert((error as Error).message.includes(source)).true();
            }
            assert((error as Error).message.includes(`/(admin)/+${special}`))
              .true();
            messages.push((error as Error).message);
          }
        }
        assert(messages[0]).equals(messages[1]);
      }
    }
  });
