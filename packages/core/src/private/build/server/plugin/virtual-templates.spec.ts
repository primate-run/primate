import plugin_virtual_templates from "#build/server/plugin/virtual-templates";
import type BuildApp from "#build/App";
import fs from "@rcompat/fs";
import test from "@rcompat/test";
import type { OnLoadResult, PluginBuild } from "esbuild";

function app(conditions: string[]) {
  return {
    config(path: string) {
      if (path === "conditions") return conditions;
      throw new Error(`unexpected config path: ${path}`);
    },
    path: { templates: fs.ref("/missing/application/templates") },
    root: fs.ref("/application"),
  } as BuildApp;
}

test.case("source builds load default templates without lib output",
  async assert => {
    const source_app = app(["@primate/source"]);
    let load: (() => Promise<OnLoadResult>) | undefined;
    const mock = {
      onResolve() {},
      onLoad(_: unknown, callback: () => Promise<OnLoadResult>) {
        load = callback;
      },
    } as unknown as PluginBuild;

    plugin_virtual_templates(source_app).setup!(mock);
    const result = await load!();

    assert(plugin_virtual_templates.defaults(source_app).path
      .endsWith("/src/private/defaults"))
      .true();
    assert((result.contents as string).includes('"app.html"')).true();
  });

test.case("default builds retain compiled template paths", assert => {
  assert(plugin_virtual_templates.defaults(app([])).path
    .endsWith("/lib/private/defaults"))
    .true();
});
