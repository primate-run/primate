---
title: Primate 0.44: guided upgrades, earlier route checks and JSON dictionaries
epoch: 0
author: terrablue
---

This is a living draft for Primate 0.44. The release has not been announced.

!!!
If you're new to Primate, we recommend reading the [quickstart] page to get
started.
!!!

## Retire the HTML and Web Components frontends

Primate no longer includes the `@primate/html` and `@primate/webc` frontends.
Applications using `.html` or `.webc` views should migrate those views to any
other supported frontend, such as Marko, HTMX, Voby, React or Svelte. Remove the
retired frontend modules from the application configuration and package
manifest after migrating every view.

## Upgrade one release line at a time

Primate now includes a read-only update guide. Run it from an application to
inspect the installed Primate version and request instructions for the immediate
next stable release line.

```bash
npx primate update
```

The command resolves the application's installed `primate` package rather than
reporting the version of a globally installed or otherwise executing CLI. It
then reads structured, versioned metadata from a Primate-owned endpoint and
prints required changes, optional recommendations and verification commands.

The guide is deliberately linear. An application on 0.42 receives the 0.42 to
0.43 transition, not a shortcut to a later release. After completing that
transition and updating dependencies together, run the command again for the
next release line.

`primate update` does not install packages, edit application files, run
migrations or execute downloaded instructions. Metadata is treated only as
validated display text and is read with a five-second deadline and a 256 KiB
streaming limit.

An application already on the current release line can receive a same-line
patch suggestion. When metadata has no transition for the installed line, the
command says that the guide is missing instead of claiming that no migration is
required. Offline, HTTP, oversized and malformed-response failures are also
reported explicitly. See [Update guidance][update-guidance].

!!!
Draft release prerequisite: the checked-in metadata currently describes 0.43
as current and contains only the 0.42 to 0.43 transition. Before announcing
0.44, add and verify the 0.43 to 0.44 guide, update the stable release values,
and separately deploy `/upgrade-guides/v1.json`. The public endpoint still
returns 404 at the time of this draft.
!!!

## Catch invalid body routes during production builds

A production build now evaluates route declarations and rejects a route that
declares a body schema without declaring its content type. The same mistake no
longer waits until a request reaches the running application.

```ts
import p from "pema";
import route from "primate/route";

const CreatePost = p({
  title: p.string,
  body: p.string,
});

export default route({
  post: route.with(
    { body: CreatePost, contentType: "application/json" },
    async request => {
      const post = await request.body.json();
      return { id: 1, ...post };
    },
  ),
});
```

The build performs this check in an isolated, time-limited process. It loads
route declarations but does not start the application server, invoke handlers,
run serve hooks or apply migrations.

Route modules and everything they import are still trusted application code.
Top-level initialization can read files, contact services or perform other I/O,
and must work on the build host. Cross-runtime builds use the build host's
runtime conditions, so target-specific declarations still need testing on the
target runtime. See [Build validation][build-validation] and [request body
validation][body-validation].

## Require a top-level object for JSON fields

Pema's JSON schema can now require a dictionary at the top level while retaining
the complete nested JSON value model.

```ts
import p from "pema";

const Preferences = p.json().dict();

Preferences.parse({
  theme: "dark",
  permissions: ["read", "write"],
  dashboard: { compact: true },
});
```

`p.json().dict()` rejects a top-level array or primitive. Nested values may
still be any valid JSON value, including arrays, objects and primitives. The
schema remains Storable with datatype `json`, so the complete object occupies
one Store field.

This is distinct from `p.dict()`. The latter is a string-key record schema whose
values all use one supplied schema, defaulting to `p.string`, and is
validation-only:

```ts
p.dict();          // Record<string, string>
p.dict(p.boolean); // Record<string, boolean>
```

Adding `.dict()` to `p.json()` constrains only the outer value; it does not
silently turn every nested object into a dictionary schema. See [JSON
values][json-values].

## Allocate portable Store sequences

Unsigned Pema integer fields can now own a portable, persistent sequence:

```ts
const Event = store({
  table: "event",
  db,
  schema: {
    id: store.key.primary(p.uuid),
    number: p.u32.sequence(),
  },
});

await Event.insert({});              // number: 1
await Event.insert({ number: 10 });  // number: 10
await Event.insert({});              // number: 11
```

Sequence fields are optional in insert input and required in stored output.
Counters survive row deletion, coordinate batches and concurrent writers, and
reject overflow rather than wrapping. Explicit high values advance the counter;
lower values never rewind it. Gaps can occur after failed inserts and are not
evidence of missing rows, so sequences must not be used for legally gapless
numbering. The API is available on `u8`, `u16`, `u32`, `u64` and `u128`, with
exact `bigint` values for the two larger widths. See [integer sequences].

## Carry private context with a history entry

Client navigation can now attach structured, ephemeral state to its destination
history entry without putting that context in the URL.

```ts
import navigate from "primate/navigate";

await navigate(`/tasks/${task.id}`, {
  state: { returnTo: "/tasks?status=open" },
});
```

The destination reads the current value through `navigate.state()`. Completion
listeners also receive it as `state` alongside `source` and `url`.

```ts
const unsubscribe = navigate.after(({ source, state, url }) => {
  console.log({ source, state, url });
});
```

State follows the exact browser history entry within one client partition,
including Back and Forward. Replacing an entry replaces its state as well. A
navigation into another client partition discards the supplied state so private
context cannot escape its source partition. Primate validates values with the
browser's structured-clone rules and does not commit state from a failed or
superseded navigation.

The value is deliberately document-local. It is absent from copied URLs, direct
loads, new tabs and full refreshes, so it is suitable for return destinations
and other transient navigation context rather than persistent preferences. See
[client navigation state][navigation-state].

## Resolve application aliases in config and migration builds

Primate's Node-oriented config and migration evaluation now bundles application
source with the application's `tsconfig.json`. Any alias in
`compilerOptions.paths` can consequently be used when loading configuration,
Stores and migration inputs.

```json
{
  "compilerOptions": {
    "paths": {
      "@db": ["./config/db.ts"],
      "@stores/*": ["./stores/*"]
    }
  }
}
```

```ts
import db from "@db";

export default db;
```

`@/` remains a convention, not a hard-coded prefix. This corrects Primate build
and migration paths; it does not teach Node to apply TypeScript aliases when a
module is executed directly outside Primate. Direct Node entrypoints still need
a relative import or a package import whose key starts with `#`. See [Database
configuration][database-configuration].

## Published Go packages load their vendored runtime

The published `@primate/go` package previously mapped its internal
`#vendored/wasm_exec` import to a source file that was not present in the npm
tarball. Importing `@primate/go/env` could therefore fail before a Go-backed
application started.

The mapping is now conditional. Source-workspace builds continue to use the
vendored file under `src/`, while ordinary installed packages resolve the copy
shipped under `lib/`.

This fix is not exclusive to 0.44. It has also shipped as
`@primate/go@0.12.1` for applications on Primate 0.43. See the [Go backend
guide][go-backend].

## Maintenance and contributor workflow

The 0.44 development line also includes maintenance that is more visible to
contributors than application users:

- Core's existing lint findings were removed, and task work must not introduce
  new lint errors or warnings.
- Runtime, environment and test dependencies were refreshed together so native
  package resolution follows the supported Node, Bun and Deno behavior.
- Runtime and platform capabilities in Primate source are expected to use the
  corresponding `@rcompat/*` packages rather than runtime-specific imports.
- Website deployment now uses a reviewed stable Flog release instead of a
  moving development build.

These changes keep the workspace reproducible and portable; they do not add a
new application API by themselves.

## Upgrade notes

### Add `contentType` beside body schemas

Search route declarations for `route.with` options that contain `body` but omit
`contentType`. Production builds now reject those declarations. Add the media
type that matches how the handler reads the body, commonly
`application/json` for `request.body.json()`.

```ts
route.with(
  { body: Input, contentType: "application/json" },
  handler,
);
```

### Choose the intended dictionary contract

Existing `p.json()` schemas continue to accept every JSON-compatible top-level
shape. Add `.dict()` only when arrays and primitives should be rejected at the
outer boundary. Keep using `p.dict(value)` when every property value must pass
the same non-JSON-field schema.

### Keep direct Node imports resolvable

Aliases configured in `tsconfig.json` work in the Primate config and migration
bundle, but not in a module launched directly by Node. Keep direct scripts on
relative or `#` package imports instead of relying on an application alias.

### Complete the 0.44 update guide before release

The repository's current metadata cannot yet guide a 0.43 application to 0.44.
Before publication, add the reviewed 0.43 to 0.44 transition, set the current
stable release only after it exists, deploy the versioned metadata resource and
verify the public URL. Until then, an HTTP failure from `primate update` is
expected and must not be described as proof that an application is current.

## Bug fixes

- Application path aliases now work when Primate evaluates configuration and
  migration-command source under Node-oriented build paths.
- Installed `@primate/go` packages resolve their shipped vendored WebAssembly
  environment instead of an unpublished source path. Primate 0.43 users can
  receive this fix through `@primate/go@0.12.1`.

## Fin

If you like Primate, consider [joining our Discord server][discord], visiting us
in [#primate on irc.libera.chat][irc], or starring us on [GitHub].

[quickstart]: /docs/quickstart
[update-guidance]: /docs/platform#update-guidance
[build-validation]: /docs/platform#build
[body-validation]: /docs/validation
[json-values]: /docs/pema/collections#json-values
[integer sequences]: /docs/pema/stores#integer-sequences
[navigation-state]: /docs/frontend/navigation#ephemeral-entry-state
[database-configuration]: /docs/database
[go-backend]: /docs/backend/go
[discord]: https://discord.gg/RSg4NNwM4f
[irc]: https://web.libera.chat#primate
[GitHub]: https://github.com/primate-run/primate
