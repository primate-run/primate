import type BuildApp from "#build/App";
import entrypoint_name from "#asset/entrypoint-name";
import plugin_alias from "#build/client/plugin/alias";
import plugin_entrypoint from "#build/client/plugin/entrypoint";
import plugin_frontend from "#build/client/plugin/frontend";
import plugin_route_module from "#build/client/plugin/route-module";
import plugin_route_view from "#build/client/plugin/route-view";
import plugin_routes from "#build/client/plugin/routes";
import plugin_server_stamp from "#build/client/plugin/server-stamp";
import plugin_view from "#build/client/plugin/view";
import plugin_app_request from "#build/shared/plugin/app-request";
import E from "#errors";
import location from "#location";
import { CodeError } from "@rcompat/error";
import * as esbuild from "esbuild";

const write_bootstrap = async (app: BuildApp) => {
  const build_start_script = `
    import serve from "primate/serve";
    import views from "app:views";
    import pages from "app:pages";
    import routes from "app:routes";
    import templates from "app:templates";
    import assets from "app:assets";
    import migrations from "app:migrations";
    import autoapply from "app:migrations/autoapply";
    import s_config from "primate/symbol/config";
    ${app.session_active ? `
    import session from "app:config:session";
    const session_config = session[s_config];
    ` : `
    const session_config = undefined;
    `}
    import facade from "$:app";

    if (facade.config("db.migrations")?.autoapply === true) {
      await autoapply(facade, migrations);
    }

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
    });

    export default app;
  `;
  await app.path.build.join("serve.js").write(build_start_script);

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

  const conflicts = Object.keys(configured).filter(name => reserved.includes(name));

  if (conflicts.length) throw E.build_reserved_entrypoints(conflicts);

  return Object.fromEntries(
    Object.entries(configured).map(([name, file]) => [
      name,
      app.path.client.join(file).path,
    ]),
  );
}

export default async function build_client(app: BuildApp) {
  app.plugin("client", plugin_frontend(app));
  app.plugin("client", plugin_alias(app));
  app.plugin("client", plugin_view(app));
  app.plugin("client", plugin_app_request(app));
  app.plugin("client", plugin_route_view(app));
  app.plugin("client", plugin_route_module(app));
  app.plugin("client", plugin_routes(app));
  app.plugin("client", plugin_server_stamp(app));
  app.plugin("client", plugin_entrypoint(app));

  app.entrypoint("import \"primate/client/app\";");

  const tsconfig = app.root.join("tsconfig.json");
  const conditions = app.conditions.values();
  const build_options: esbuild.BuildOptions = {
    plugins: app.plugins("client"),
    outdir: app.runpath(location.client).path,
    entryPoints: {
      app: "app:client",
      ...user_entrypoints(app),
    },
    conditions: ["style", "browser", "default", "module", ...conditions],
    resolveExtensions: [".ts", ".js", ...app.extensions("frontend", { client: true })],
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
      splitting: false,
    }
    : {
      entryNames: "[name]-[hash]",
      minify: true,
      splitting: true,
    };

  const options: esbuild.BuildOptions = { ...build_options, ...mode_options };

  try {
    let result: esbuild.BuildResult;
    if (app.mode === "development") {
      const context = await esbuild.context(options);
      await context.watch();
      result = await context.rebuild();
      await context.serve(app.livereload);
    } else {
      result = await esbuild.build(options);
    }

    app.client_entrypoints = Object.fromEntries(Object.entries(
      result.metafile!.outputs,
    ).flatMap(([output, metadata]) => metadata.entryPoint === undefined
      ? []
      : [[`/${output.replaceAll("\\", "/").split("/").at(-1)}`,
        entrypoint_name(output)]],
    ));
  } catch (cause: any) {
    const original = cause?.errors?.[0]?.detail;
    if (CodeError.is(original)) throw original;
    throw cause;
  }

  await write_bootstrap(app);
}
