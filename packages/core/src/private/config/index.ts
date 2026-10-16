import type EnvSchema from "#app/EnvSchema";
import AppFacade from "#app/Facade";
import schema from "#config/schema";
import type DB from "#db/DB";
import E from "#errors";
import type I18NConfig from "#i18n/Config";
import is from "@rcompat/is";
import type { ObjectType } from "pema";
import ParseError from "pema/ParseError";

type ConfigInput<
  P extends EnvSchema,
  I extends I18NConfig | undefined,
  T extends Record<string, string>,
  D extends DB,
> = typeof schema.input & {
  client?: {
    partitions: T;
    routes: Record<string, keyof NoInfer<T> & string>;
  };
  migrations?: {
    table: string;
    db: D;
  };
  env?: { schema?: ObjectType<P> };
  i18n?: I;
};

export default function config<
  P extends EnvSchema = EnvSchema,
  const I extends I18NConfig | undefined = undefined,
  const T extends Record<string, string> = Record<string, string>,
  D extends DB = DB,
>(
  input: ConfigInput<P, I, T, D> = {} as ConfigInput<P, I, T, D>,
): AppFacade<P, I, D> {
  const migrations = (input as {
    db?: { migrations?: unknown };
  }).db?.migrations;
  if (is.dict(migrations) && "autoapply" in migrations) {
    throw E.config_migrations_autoapply_removed();
  }
  const client = (input as { client?: unknown }).client;
  if (is.dict(client) && "groups" in client) {
    throw E.config_client_groups_removed();
  }
  const timeout = (input as { http?: { timeout?: unknown } }).http?.timeout;
  if (is.number(timeout)) {
    throw new ParseError([{
      input: timeout,
      message: "expected an object in 0.43; replace the number with "
        + `{ inactivity: ${timeout} }`,
      path: "/http/timeout",
      type: "invalid_type",
    }]);
  }
  return new AppFacade<P, I, D>(schema.parse(input as typeof schema.input));
}
