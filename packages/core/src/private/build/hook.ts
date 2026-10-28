import type BuildApp from "#build/App";
import build_client from "#build/client/index";
import build_server from "#build/server/index";
import migration_files from "#db/migration/files";
import migration_plan from "#db/migration/plan";
import E from "#errors";
import location from "#location";
import $router from "#request/router";
import s_layout_depth from "#symbol/layout-depth";
import assert from "@rcompat/assert";
import cli from "@rcompat/cli";
import runtime from "@rcompat/runtime";

const package_json = await runtime.packageJSON(import.meta.dirname);
const version = assert.string(package_json.version);

async function pre(app: BuildApp) {
  const build_json = app.path.build.join("build.json");
  const build_path = app.path.build;
  if (await build_path.exists() && !await build_json.exists()) {
    throw E.build_previous_build_exists(build_path);
  }
  await app.path.build.remove();
  await app.path.build.createDirectory();
  // early stub in case of build errors
  await app.path.build.join("build.json").writeJSON({});
  await app.runpath(location.client).createDirectory();
  const stamp = app.runpath("client", "server-stamp.js");
  await stamp.write("export default 0;\n");
  const router = await $router(
    app.path.routes,
    app.extensions("backend"),
    app.extensions("frontend"),
  );
  app.set(s_layout_depth, router.depth("layout"));
  const session_ts = app.path.config.join("session.ts");
  const session_js = app.path.config.join("session.js");
  app.session_active = await session_ts.exists() || await session_js.exists();
}

async function post(app: BuildApp) {
  app.log.trace`building client`;
  await build_client(app);
  app.log.trace`building server`;
  await build_server(app);

  // write build.json with version and migration heads
  const migrations_dir = app.root.join("migrations");
  let migration_heads: string[] = [];
  if (await migrations_dir.exists()) {
    const files = await migration_files(migrations_dir);
    migration_heads = migration_plan(files, []).heads;
  }
  // overwrite stub
  await app.path.build.join("build.json").writeJSON({
    version,
    migration_heads,
  });

  app.log.print`✓ build path  ${cli.fg.dim(app.path.build.path)}\n`;
  await app.cleanup();
  return app;
}

export default async function run_build_hooks(app: BuildApp) {
  await pre(app);
  await app.build_hooks(app);
  return post(app);
}
