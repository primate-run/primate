import type AppFacade from "#app/Facade";
import type { Schema as LogSchema } from "#logger";
import type Mode from "#Mode";
import type RequestHook from "#module/RequestHook";
import type RouteHandler from "#route/Handler";
import type RouteOptions from "#route/Options";
import type SessionConfig from "#session/Config";
import type { MigrationEntry } from "#db/migration/production";
import type { Dict } from "@rcompat/type";

type Import = {
  default: unknown;
} & Dict;

type Route = Dict<{
  handler: RouteHandler;
  options: RouteOptions;
}>;

type ServeInit = {
  assets: {
    client: Dict<{ mime: string; data: string }>;
    entrypoints: Dict<string>;
    imports: Dict<string[]>;
    static: Dict<{ mime: string; data: string }>;
  };
  views?: [string, Import][];
  pages?: [string, string][];
  facade: AppFacade;
  routes: [string, Route | RequestHook][];
  mode: Mode;
  target: string;
  log: typeof LogSchema.infer;
  migrations: MigrationEntry[];
  templates: Dict<string>;
  session?: SessionConfig;
};

export type { ServeInit as default };
