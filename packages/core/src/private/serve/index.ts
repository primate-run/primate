import { s_attach, s_config } from "#app/Facade";
import E from "#db/errors";
import { migration_status } from "#db/migration/production";
import ServeApp from "#serve/App";
import serve_hook from "#serve/hook";
import type ServeInit from "#serve/Init";
import is from "@rcompat/is";

export default async (
  root: string,
  options: ServeInit,
  controls: { listen?: boolean } = {},
) => {
  const facade = options.facade;

  const app = await new ServeApp(root, options).init() as ServeApp;

  facade[s_attach](app);

  const config = facade[s_config];
  const migrations = config.migrations;

  if (is.defined(migrations)) {
    const status = await migration_status(facade, options.migrations);
    if (status.status === "pending") throw E.unapplied_migrations();
  }
  if (controls.listen !== false) return serve_hook(app);
  await app.serve_hooks(app);
  await app.prepare();
  return app;
};
