import type EnvSchema from "#app/EnvSchema";
import AppFacade from "#app/Facade";
import schema from "#config/schema";
import type DB from "#db/DB";
import E from "#errors";
import type I18NConfig from "#i18n/Config";
import is from "@rcompat/is";
import type { ObjectType } from "pema";

type ConfigInput<
  P extends EnvSchema,
  I extends I18NConfig | undefined,
  G extends Record<string, string>,
> = typeof schema.input & {
  client?: {
    groups: G;
    routes: Record<string, keyof NoInfer<G> & string>;
  };
  db?: {
    migrations?: {
      table: string;
      db: DB;
    };
  };
  env?: { schema?: ObjectType<P> };
  i18n?: I;
};

export default function config<
  P extends EnvSchema = EnvSchema,
  const I extends I18NConfig | undefined = undefined,
  const G extends Record<string, string> = Record<string, string>,
>(
  input: ConfigInput<P, I, G> = {} as ConfigInput<P, I, G>,
): AppFacade<P, I> {
  const migrations = (input as {
    db?: { migrations?: unknown };
  }).db?.migrations;
  if (is.dict(migrations) && "autoapply" in migrations) {
    throw E.config_migrations_autoapply_removed();
  }
  return new AppFacade<P, I>(schema.parse(input as typeof schema.input));
}
