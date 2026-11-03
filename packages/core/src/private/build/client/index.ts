import type BuildApp from "#build/App";
import plugin_alias from "#build/client/plugin/alias";
import plugin_config from "#build/client/plugin/config";
import plugin_entrypoint from "#build/client/plugin/entrypoint";
import client_metadata from "#build/client/metadata";
import plugin_frontend from "#build/client/plugin/frontend";
import plugin_partition from "#build/client/plugin/partition";
import plugin_route_group from "#build/client/plugin/route-group";
import plugin_route_view from "#build/client/plugin/route-view";
import plugin_routes from "#build/client/plugin/routes";
import plugin_server_stamp from "#build/client/plugin/server-stamp";
import plugin_view from "#build/client/plugin/view";
import plugin_app_request from "#build/shared/plugin/app-request";
import E from "#errors";
import location from "#location";
import group from "#route/group";
import errors from "@rcompat/error";
import fs from "@rcompat/fs";
import * as esbuild from "esbuild";
import is from "@rcompat/is";

function client_conditions(app: BuildApp) {
  return [
    "style",
    "browser",
    "default",
    "module",
    ...app.conditions,
    ...app.config("conditions"),
  ];
}

const write_bootstrap = async (app: BuildApp) => {
  const script = (listen: boolean) => `
    import serve from "primate/serve";
    import views from "app:views";
    import pages from "app:pages";
    import routes from "app:routes";
    import templates from "app:templates";
    import assets from "app:assets";
    import migrations from "app:migrations";
    import s_config from "primate/symbol/config";
    ${app.session_active ? `
    import session from "app:config:session";
    const session_config = session[s_config];
    ` : `
    const session_config = undefined;
    `}
    import facade from "$:app";

    const app = await serve(import.meta.url, {
      assets,
      facade,
      routes,
      views,
      pages,
      templates,
      session: session_config,
      mode: "${app.mode}",
      target: "${app.target.name}",
      log: "${app.log.level}",
      migrations,
    }${listen ? "" : ", { listen: false }"});

    export default app;
  `;
  await app.path.build.join("serve.js").write(script(true));
  if (app.mode === "testing") {
    await app.path.build.join("test-entry.js").write(script(false));
  }

  const migrate_script = `
    import facade from "$:app";
    import migrations from "app:migrations";
    import migrate from "app:migrations/entrypoint";

    await migrate(facade, migrations);
  `;
  await app.path.build.join("migrate-entry.js").write(migrate_script);
};

function user_entrypoints(app: BuildApp) {
  const configured = app.config("entrypoints") ?? {};
  const reserved = ["app", "head", "body"];

  const conflicts = Object.keys(configured).filter(name =>
    reserved.includes(name));

  if (conflicts.length > 0) throw E.build_reserved_entrypoints(conflicts);

  return Object.fromEntries(
    Object.entries(configured).map(([name, file]) => [
      name,
      app.path.client.join(file).path,
    ]),
  );
}

async function build_client(app: BuildApp) {
  app.plugin("client", plugin_frontend(app));
  app.plugin("client", plugin_partition);
  app.plugin("client", plugin_alias(app));
  app.plugin("client", plugin_config(app));
  app.plugin("client", plugin_view(app));
  app.plugin("client", plugin_app_request(app));
  app.plugin("client", plugin_route_view(app));
  app.plugin("client", plugin_route_group(app));
  app.plugin("client", plugin_routes(app));
  app.plugin("client", plugin_server_stamp(app));
  app.plugin("client", plugin_entrypoint(app));

  app.entrypoint("import \"primate/client/app\";");

  const tsconfig = app.root.join("tsconfig.json");
  const build_options: esbuild.BuildOptions = {
    conditions: build_client.conditions(app),
    resolveExtensions: [
      ".ts",
      ".js",
      ...app.extensions("frontend", { client: true }),
    ],
    ...await tsconfig.exists() ? { tsconfig: tsconfig.path } : {},
    bundle: true,
    format: "esm",
    logLevel: "silent",
    loader: app.config("loaders"),
    metafile: true,
  };

  if (app.mode === "development") {
    const NO_HR = app.config("livereload.exclude") ?? [];

    app.entrypoint(`
    const NO_HR = ${JSON.stringify(NO_HR)};
    const live_reload = new EventSource("/esbuild");
    const close_live_reload = () => live_reload.close();
    addEventListener("pagehide", close_live_reload);
    addEventListener("beforeunload", close_live_reload);
    live_reload.addEventListener("change", () => {
      if (!NO_HR.includes(location.pathname)) {
        close_live_reload();
        location.reload();
      }
    });
  `);
  }

  const mode_options: esbuild.BuildOptions = app.mode === "development"
    ? {
      entryNames: "[name]",
      minify: false,
      splitting: true,
    }
    : {
      entryNames: "[name]-[hash]",
      minify: true,
      splitting: true,
    };

  try {
    const entrypoints: Record<string, string> = {};
    const imports: Record<string, string[]> = {};
    const client_dir = app.runpath(location.client);
    const default_partition = app.client_partitions.resolve("/");
    for (const partition of app.client_partitions.values) {
      const files = await app.path.routes.files({ recursive: true });
      const groups = [...new Set(files.flatMap(file => {
        const relative = app.basename(file, app.path.routes);
        const route_group_name = group.route_group(relative);
        if (is.undefined(route_group_name)) return [];
        const pathname = `/${group.route_path(relative)}`;
        return app.client_partitions.resolve(pathname).name === partition.name
          ? [route_group_name]
          : [];
      }))].toSorted();
      const relative = partition.prefix.slice(1, -1);
      const outdir = relative === ""
        ? client_dir
        : client_dir.join(relative);
      const options: esbuild.BuildOptions = {
        ...build_options,
        ...mode_options,
        plugins: app.plugins("client", partition),
        outdir: outdir.path,
        publicPath: partition.prefix,
        entryPoints: {
          app: "app:client",
          ...Object.fromEntries(groups.map(route_group_name => [
            group.group_entrypoint(route_group_name),
            `app:route-group/${route_group_name}`,
          ])),
          ...user_entrypoints(app),
        },
      };
      let result: esbuild.BuildResult;
      if (app.mode === "development") {
        const context = await esbuild.context(options);
        await context.watch();
        result = await context.rebuild();
        if (partition.name === default_partition.name) {
          await context.serve({
            ...app.livereload,
            servedir: client_dir.path,
          });
        }
      } else {
        result = await esbuild.build(options);
      }

      const pathname = (output: string) => {
        const relative_output = fs.resolve(output).relativeTo(client_dir)
          .replaceAll("\\", "/");
        return relative_output.startsWith("/")
          ? relative_output
          : `/${relative_output}`;
      };
      const metadata = client_metadata(
        result.metafile!.outputs,
        pathname,
        app.mode !== "development",
      );
      Object.assign(entrypoints, metadata.entrypoints);
      Object.assign(imports, metadata.imports);
    }
    app.client_entrypoints = entrypoints;
    app.client_imports = imports;
  } catch (cause: any) {
    const original = cause?.errors?.[0]?.detail;
    if (errors.CodeError.is(original)) throw original;
    throw cause;
  }

  await write_bootstrap(app);
}

build_client.conditions = client_conditions;

export default build_client;
