import { s_attach, s_config } from "#app/Facade";
import E from "#db/errors";
import { migration_status } from "#db/migrate/production";
import ServeApp from "#serve/App";
import serve_hook from "#serve/hook";
import type ServeInit from "#serve/Init";
import is from "@rcompat/is";

export default async (root: string, options: ServeInit) => {
  const facade = options.facade;

  const app = await new ServeApp(root, options).init() as ServeApp;

  facade[s_attach](app);

  const config = facade[s_config];
  const migrations = config.db.migrations;

  if (is.defined(migrations)) {
    const status = await migration_status(facade, options.migrations);
    if (status.status === "pending") throw E.unapplied_migrations();
    if (status.status === "ahead") {
      throw E.migration_ahead(status.current, status.target);
    }
  }
  return serve_hook(app);
};
