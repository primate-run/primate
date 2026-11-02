import type BuildApp from "#build/App";
import plugin_assets from "#build/server/plugin/assets";
import plugin_config from "#build/server/plugin/config";
import plugin_frontend from "#build/server/plugin/frontend";
import plugin_live_reload from "#build/server/plugin/live-reload";
import plugin_migrations from "#build/server/plugin/migrations";
import plugin_native_addons from "#build/server/plugin/native-addons";
import plugin_node_imports from "#build/server/plugin/node-imports";
import plugin_requires from "#build/server/plugin/requires";
import plugin_roots from "#build/server/plugin/roots";
import plugin_route from "#build/server/plugin/route";
import plugin_route_client from "#build/server/plugin/route-client";
import plugin_view from "#build/server/plugin/view";
import plugin_views from "#build/server/plugin/views";
import plugin_virtual_templates from "#build/server/plugin/virtual-templates";
import plugin_virtual_routes from "#build/server/plugin/virtual-routes";
import plugin_wasm from "#build/server/plugin/wasm";
import plugin_app_request from "#build/shared/plugin/app-request";
import validate_routes from "#build/server/validate-routes";
import * as esbuild from "esbuild";
import is from "@rcompat/is";

type SourceMap = {
  sources: string[];
  sourcesContent?: string[];
};

function relative(file: string, root: string) {
  const normalized_file = file.replaceAll("\\", "/");
  const normalized_root = root.replaceAll("\\", "/").replace(/\/$/, "");
  const prefix = `${normalized_root}/`;
  return normalized_file.startsWith(prefix)
    ? normalized_file.slice(prefix.length)
    : undefined;
}

async function app_source(app: BuildApp, source: string, map_file: string) {
  if (source.startsWith("primate-route:")) {
    const route = source.slice("primate-route:".length);
    for (const extension of app.extensions("bundler")) {
      const file = app.path.routes.join(route + extension);
      if (await file.exists()) return `primate-app:routes/${route}${extension}`;
    }
    return source;
  }

  let path = source;
  if (!path.startsWith("/")) {
    try {
      path = decodeURIComponent(new URL(path, `file://${map_file}`).pathname);
    } catch {
      // Preserve non-URL esbuild namespaces for the runtime filter.
    }
  }
  const project_path = relative(path, app.root.path);
  return is.undefined(project_path) ? source : `primate-app:${project_path}`;
}

async function normalize_sources(app: BuildApp, output: string) {
  const file = app.path.build.join(`${output}.js.map`);
  const map = JSON.parse(await file.text()) as SourceMap;
  map.sources = await Promise.all(map.sources.map(source =>
    app_source(app, source, file.path)));
  delete map.sourcesContent;
  await file.writeJSON(map);
}

export default async function build_server(app: BuildApp) {
  app.plugin("server", plugin_node_imports(app));
  app.plugin("server", plugin_frontend(app));
  app.plugin("server", plugin_view(app));
  if (app.mode === "development") app.plugin("server", plugin_live_reload(app));
  app.plugin("server", plugin_virtual_templates(app));
  app.plugin("server", plugin_virtual_routes(app));
  app.plugin("server", plugin_route_client(app));
  app.plugin("server", plugin_route(app));
  app.plugin("server", plugin_roots(app));
  app.plugin("server", plugin_views(app));
  app.plugin("server", plugin_assets(app));
  app.plugin("server", plugin_migrations(app));
  app.plugin("server", plugin_native_addons(app));
  app.plugin("server", plugin_requires(app));
  app.plugin("server", plugin_config(app));
  app.plugin("server", plugin_wasm(app));
  app.plugin("server", plugin_app_request(app));

  const tsconfig_json = app.root.join("tsconfig.json");
  const options: esbuild.BuildOptions = {
    entryPoints: app.mode === "development"
      ? [app.path.build.join("serve.js").path]
      : app.mode === "testing"
      ? { test: app.path.build.join("test-entry.js").path }
      : {
        server: app.path.build.join("serve.js").path,
        migrate: app.path.build.join("migrate-entry.js").path,
      },
    ...app.mode === "development"
      ? { outfile: app.path.build.join("server.js").path }
      : { outdir: app.path.build.path },
    bundle: true,
    minify: app.mode !== "development",
    sourcemap: app.mode === "production" ? "linked" : false,
    sourcesContent: false,
    platform: "node",
    format: "esm",
    packages: app.mode === "development" ? "external" : undefined,
    external: [
      ...app.target.externals,
      ...app.config("build.external"),
    ],
    loader: {
      ".json": "json",
    },
    banner: {
      js: `import { createRequire as __createRequire } from "node:module";
      const __filename = import.meta.filename;
      const __dirname = import.meta.dirname;
      const require = __createRequire(import.meta.url);`,
    },
    nodePaths: [app.root.join("node_modules").path],
    resolveExtensions: app.extensions("bundler"),
    absWorkingDir: app.root.path,
    ...await tsconfig_json.exists() ? { tsconfig: tsconfig_json.path } : {},
    conditions: [
      ...app.target.conditions,                 // node | deno | bun
      ...app.conditions,                        // set by modules
      ...app.config("conditions"),              // set by user,
      "module", "import", "runtime", "default", // defaults
    ],
    plugins: app.plugins("server"),
    write: app.mode !== "development",
  };
  if (app.mode === "development") {
    const context = await esbuild.context(options);
    await context.watch();
  } else {
    await validate_routes(app, options);
    await esbuild.build(options);
    if (app.mode === "production") {
      await Promise.all(["server", "migrate"].map(output =>
        normalize_sources(app, output)));
    }
  }
}
