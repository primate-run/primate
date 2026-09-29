import type EnvSchema from "#app/EnvSchema";
import AppFacade from "#app/Facade";
import schema from "#config/schema";
import type DB from "#db/DB";
import type I18NConfig from "#i18n/Config";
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
      /**
       * @deprecated Apply migrations explicitly with `primate migrate:apply`
       * during development or `build/migrate.js apply` in production.
       * This option will be removed in 0.42.
       */
      autoapply?: boolean;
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
  return new AppFacade<P, I>(schema.parse(input as typeof schema.input));
}
