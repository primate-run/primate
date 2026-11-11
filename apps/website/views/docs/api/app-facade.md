---
title: App Facade API
---

# App Facade API

`primate/AppFacade` is a type-only entrypoint for the value returned by
[`config()`](/api/config#config) and exported from `config/app.ts`.

```ts
import type AppFacade from "primate/AppFacade";
```

Application code normally imports the configured instance rather than this
type. See the [Application guide](/docs/application) for usage patterns and the
[Configuration guide](/docs/configuration) for creating the instance.

## `AppFacade`

```ts api-types
declare class AppFacade<
  T extends EnvSchema = EnvSchema,
  I extends I18NConfig | undefined = undefined,
  D extends DB = DB,
> {
  get i18n(): I18NRuntime<I>;
  config<P extends string>(path: P): ConfigValue<P>;
  migrate(value: MigrationDeclaration<D>): MigrationDeclaration<D>;
  env<K extends keyof T>(key: K): T[K]["infer"];
  get views(): ViewBag;
  get root(): FileRef;
  get log(): AppLogger;
}
```

`ConfigValue`, `ViewBag`, and `AppLogger` are readable representations of
inferred supporting contracts; they are not exports from `primate/AppFacade`.
The constructor and framework attachment symbols are internal and are omitted.

## `app.i18n`

```ts
get i18n(): I18NRuntime<I>;
```

Localization facade inferred from `input.i18n`. This is the only facade member
available in browser builds. Without i18n configuration, accessing localization
operations uses the missing-i18n behavior. See the
[`primate/i18n` API](/api/i18n) and
[Internationalization guide](/docs/i18n).

## `app.config()`

```ts
config<P extends string>(path: P): ConfigValue<P>;
```

Reads the parsed configuration through a dot-separated path. TypeScript infers
the result for valid paths, including applied defaults. This method is
server-only and throws when called from a browser build.

```ts
import app from "@/config/app";

const port = app.config("http.port"); // number
```

## `app.migrate()`

```ts
migrate(
  value: MigrationDeclaration<D>,
): MigrationDeclaration<D>;
```

Validates and normalizes an application migration declaration while preserving
the configured migration database type. It requires an eight-character
lowercase hexadecimal `id`, unique valid parent IDs, and an optional function
`run`. Invalid declarations throw migration diagnostics. This method is
server-only and throws in browser builds.

## `MigrationDeclaration`

Supporting input/output type for [`app.migrate()`](#app-migrate).

```ts
type MigrationDeclaration<D extends DB = DB> = {
  id: string;
  parents: readonly string[];
  run?: (db: D) => MaybePromise<unknown>;
};
```

## `app.env()`

```ts
env<K extends keyof T>(key: K): T[K]["infer"];
```

With [`env.schema`](/api/config#input-env-schema), returns the parsed value for
a declared key and throws when the key is missing from the parsed environment.
Without a schema, it reads the named environment value as `unknown`. Invalid
schema input fails when the server facade is attached. `env()` is server-only
and throws in browser builds.

## `app.views`

```ts
get views(): ViewBag;
```

The server's loaded view registry. It becomes available after the application
facade is attached to the serving app; access before that point throws. This
property is not available in browser builds.

```ts
const render = app.views.get<
  (props: { title: string }) => string | Promise<string>
>("docs/home/index.md");
```

## `ViewBag`

Framework-owned supporting shape returned by [`app.views`](#app-views). It is
not exported from `primate/AppFacade`.

```ts
type ViewBag = {
  get<T>(name: string): T;
  try(name: string): unknown | undefined;
  has(name: string): boolean;
  keys(): string[];
  values(): unknown[];
  entries(): [string, unknown][];
};
```

`get()` resolves registered frontend extensions and throws when no view exists.
`try()` returns `undefined` instead. The collection methods return snapshots of
the current registry.

## `app.root`

```ts
get root(): FileRef;
```

Project-root filesystem reference from `@rcompat/fs`. It becomes available
after server attachment and throws when used too early. In browser builds the
getter always throws.

## `app.log`

```ts
get log(): AppLogger;
```

Application logger attached to the serving app. It throws before server
attachment and in browser builds.

## `AppLogger`

Supporting shape returned by [`app.log`](#app-log).

```ts
type AppLogger = {
  readonly deprecations: readonly {
    deprecated: string;
    message: string;
    replacement: string;
  }[];
  readonly level: string;
  print(strings: TemplateStringsArray, ...params: unknown[]): void;
  system(strings: TemplateStringsArray, ...params: unknown[]): void;
  trace(strings: TemplateStringsArray, ...params: unknown[]): void;
  info(strings: TemplateStringsArray, ...params: unknown[]): void;
  warn(strings: TemplateStringsArray, ...params: unknown[]): void;
  deprecate(deprecated: string, replacement: string): void;
  error(error: unknown): void;
};
```

`trace`, `info`, and `warn` are tagged-template methods and notify registered
module log hooks even when their level is below the console threshold. `print`
and `system` write unclassified output. `error()` accepts an unknown thrown
value.

`deprecate()` reports that an API was actually used and names its supported
replacement. It emits every time it is called, regardless of the configured log
level. Calls made while building are also retained as build diagnostics for
strict-build handling; runtime calls remain warnings and never become failures.
The `deprecations` snapshot contains only diagnostics attributed to the active
build. Deprecation log hooks receive the `"deprecation"` level.

## Browser availability

The browser-conditioned `AppFacade` keeps the typed `i18n` getter. `config()`,
`migrate()`, `env()`, `root`, and `log` throw explicit server-only errors;
`views` is absent. Do not import server configuration or environment access
into frontend code.
