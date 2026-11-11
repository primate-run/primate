---
title: Configuration API
---

# Configuration API

`primate/app` validates application configuration and returns the
application facade exported by `config/app.ts`.

```ts
import app from "primate/app";
```

This page is a lookup for accepted keys, defaults, and validation. See the
[Configuration guide](/docs/configuration) for deployment advice and examples,
the [Modules guide](/docs/modules) for writing extensions, and the
[`AppFacade` API](/api/app-facade) for the returned value.

## `app()`

```ts api-types
function app<
  P extends EnvSchema = EnvSchema,
  const I extends I18NConfig | undefined = undefined,
  const T extends Record<string, string> = Record<string, string>,
  D extends DB = DB,
>(input?: ConfigInput<P, I, T, D>): AppFacade<P, I, D>;
```

**Parameters:** `input` is optional and defaults to `{}`. Pema validates it,
applies defaults, and rejects invalid values. `http.timeout` is explicitly
closed and rejects unknown members.

**Returns:** An [`AppFacade<P, I, D>`](/api/app-facade#appfacade) preserving the
inferred environment, localization, and migration-database types.

**Throws:** A Pema parse error for invalid configuration. Removed
`db.migrations.autoapply`, `client.groups`, and numeric `http.timeout` forms
produce migration diagnostics instead of being ignored.

```ts
// config/app.ts
import app from "primate/app";

export default app({
  http: { port: 8080 },
});
```

## `ConfigInput`

`ConfigInput` is an inferred supporting type, not a named export from
`primate/app`. The following expanded shape represents the current public
input contract; generic refinements preserve partition, environment, i18n, and
database inference.

`primate/config` remains a deprecated compatibility entrypoint. Calling its
factory emits a diagnostic directing applications to `primate/app`; it
otherwise uses the same implementation and validation behavior.

```ts api-types
type ConfigInput<P, I, T, D> = {
  build?: { external?: string[] };
  conditions?: string[];
  client?: {
    partitions: T;
    routes: Record<string, keyof NoInfer<T> & string>;
  };
  http?: {
    csp?: Record<string, string[]>;
    headers?: Record<string, string>;
    host?: string;
    port?: number;
    timeout?: {
      inactivity?: number;
      request?: number;
      headers?: number;
    };
    ssl?: { cert?: string; key?: string };
    static?: { root?: string };
  };
  livereload?: {
    exclude?: string[];
    host?: string;
    port?: number;
  };
  migrations?: { table: string; db: D };
  env?: { schema?: ObjectType<P> };
  i18n?: I;
  loaders?: Record<string, "file">;
  entrypoints?: Record<string, string>;
  modules?: Module[];
};
```

## `input.build.external`

```ts
build?: { external?: string[] };
```

Packages or import paths excluded from the production server bundle. The
default is `[]`; duplicate entries are rejected. External packages must be
available in the production installation.

## `input.conditions`

```ts
conditions?: string[];
```

Additional package export conditions used by client and server builds. The
default is `[]`; duplicate entries are rejected.

## `input.client`

```ts
client?: {
  partitions: Record<string, string>;
  routes: Record<string, string>;
};
```

Defines isolated client bundles and maps route prefixes to partition names.
Both maps are required when `client` is present. Route values are constrained
to inferred `partitions` keys. The complete prefix and isolation rules are in
the [Configuration guide](/docs/configuration#client-partitions).

## `input.http.csp`

```ts
csp?: Record<string, string[]>;
```

Content-Security-Policy directives. No policy is emitted by default.

## `input.http.headers`

```ts
headers?: Record<string, string>;
```

Default response headers added while rendering application views. The default
is no additional headers.

## `input.http.host`

```ts
host?: string;
```

Server host. Defaults to `HOST` from the environment, then `"localhost"`.

## `input.http.port`

```ts
port?: number;
```

Unsigned valid TCP port. Defaults to numeric `PORT` from the environment, then
`6161`.

## `input.http.timeout`

```ts
timeout?: {
  inactivity?: number;
  request?: number;
  headers?: number;
};
```

Optional whole-millisecond network clocks. `inactivity` accepts `0` through
`255000`; `request` and `headers` accept `0` through `2147483647`. Omitted
members preserve runtime defaults. Runtime support and interactions are listed
in the [Configuration guide](/docs/configuration#http-timeout).

## `input.http.ssl`

```ts
ssl?: { cert?: string; key?: string };
```

Certificate and private-key paths. HTTPS is active only when both are defined.
Both values default to `undefined`.

## `input.http.static.root`

```ts
static?: { root?: string };
```

URL root under which files from the application `static` directory are served.
Defaults to `"/"`.

## `input.livereload`

```ts
livereload?: {
  exclude?: string[];
  host?: string;
  port?: number;
};
```

Development live-reload exclusions and endpoint overrides. `host` defaults to
the configured HTTP host and `port` defaults to one less than the configured
HTTP port when Primate resolves the live-reload endpoint.

## `input.migrations`

```ts
migrations?: { table: string; db: DB };
```

Configures the application migration ledger and preserves `db` in the returned
facade's migration declaration type. There is no default migration ledger;
migrations are applied explicitly rather than at server startup.

## `input.env.schema`

```ts
env?: { schema?: ObjectType<EnvSchema> };
```

Pema object schema for environment values. When present, values are parsed when
the server facade is attached and [`app.env()`](/api/app-facade#app-env)
becomes key- and result-typed. The default is no schema.

## `input.i18n`

```ts
i18n?: I18NConfig;
```

Localization configuration. The default is `undefined`, which installs the
missing-i18n facade. See the [`primate/i18n` API](/api/i18n) and
[Internationalization guide](/docs/i18n).

## `input.loaders`

```ts
loaders?: Record<string, "file">;
```

Maps file extensions to esbuild loaders. The only accepted value is `"file"`.
The default is no additional loader mapping.

## `input.entrypoints`

```ts
entrypoints?: Record<string, string>;
```

Named files from `client` bundled for matching HTML template placeholders.
The default is no named entrypoints. `app`, `head`, and `body` are reserved.

## `input.modules`

```ts api-types
modules?: Module[];
```

Extension modules initialized in array order. The default is `[]`; module names
must be unique. See the [`Module` API](/api/module#module).
