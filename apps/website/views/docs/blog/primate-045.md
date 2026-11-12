---
title: "Primate 0.45: SQL transactions, Kotlin backend and iOS apps"
epoch: 1793793600
author: terrablue
---

Primate 0.45 brings coordinated transactions to SQL stores, adds Kotlin as
a supported backend, and introduces native iOS application targets. It also
updates the Go, Python, and Ruby SDKs, adds in-process request testing, expands
the API reference, and provides actionable deprecation diagnostics for
upgrades.

!!!
If you're new to Primate, we recommend reading the [quickstart] page to get
started.
!!!

## SQL transactions

PostgreSQL, MySQL, Oracle, and SQLite stores can share a transaction when they
use the same database instance. There is no need to change imported store
modules or pass a transaction to every call. This withdrawal route validates
its request body, locks the account for the balance check, and updates the
account and its ledger together:

[s=transactions/withdrawal-route]

`db.transaction()` starts the transaction; Primate does not start one around
each request or store call. `await tx.commit()` saves all its changes. If the
scope ends without a commit, `await using` waits for rollback before the
surrounding error handler runs. Nested transactions on the same database are
rejected, and work that outlives the scope fails rather than silently running
outside the transaction.

Returning the `409` response without calling `commit()` first causes async
disposal to await rollback and release the lock before the handler completes.
If either write throws, disposal likewise rolls back before Primate invokes its
error handling. On success, the route commits before returning `201`; the SQL
commit is durable even if later HTTP delivery fails.

PostgreSQL, MySQL, and Oracle provide held row locks with their native
lock strengths. SQLite uses a database-wide `BEGIN IMMEDIATE` fence, so its
`Store.lock()` returns the requested row under that fence rather than claiming
a row-level lock. MemoryDB, JSONDB, and MongoDB do not support this transaction
API. See the [Store transaction reference] for lifecycle, errors, and backend
details.

[Store transaction reference]: /api/store#sql-transactions

## Kotlin backend

Primate 0.45 adds Kotlin as a supported backend. Install `@primate/kotlin`, add
the `run.primate:kotlin` SDK to a Kotlin Multiplatform `wasmJs` executable, and
write ordinary `.kt` routes with suspending handlers:

```kotlin
// routes/extended-route/Index.kt
package routes.extended_route

import kotlinx.coroutines.delay
import run.primate.Route

fun main() {
  Route.get {
    delay(10)
    mapOf("message" to "Hello from Kotlin")
  }
}
```

Kotlin routes support all Primate HTTP methods, content types, repeated
filenames, and dynamic paths. During development, Primate reuses the project's
Gradle connection across route edits; there is no separate service to install
or manage.

The SDK exposes requests, redirects, errors, views, and suspending sessions with
ordinary Kotlin maps. Request, transaction, and session context remains attached
after coroutine suspension and host Promises. The same production artifact runs
on Node, Bun, and Deno. Start with [Add a Kotlin backend], then see the
[Kotlin backend reference] for API details.

Kotlin, Go, Python, and Ruby routes can also return explicit binary, JSON, text,
null, and abort responses. Their SSE and WebSocket callbacks stay live across
the Wasm boundary while Primate's existing Core transports handle streaming,
disconnect cleanup, and socket upgrades.
All four SDKs can now return a page response with props, selecting the frontend
component collocated with the active route without specifying its filename.
For example, a Kotlin `Response.Page(mapOf("name" to "Ada"))` in `Index.kt`
renders its adjacent `Index.svelte`. Deferred page props remain JS/TS only.
For Kotlin, register `kotlin()` before the frontend module in app configuration
when both files share the `Index` basename.

[Add a Kotlin backend]: /guides/backends/add-a-kotlin-backend
[Kotlin backend reference]: /docs/kotlin

## iOS apps

Native apps can now target iOS. `primate dev --target=ios` boots an iOS
Simulator and shows your app in it while the development server keeps running on
your machine, so live reload works the same way it does in a desktop window.

```bash
bunx --bun primate dev --target=ios
bunx --bun primate build --target=ios          # offline simulator app
bunx --bun primate build --target=ios-device   # signed for a paired iPhone
```

An iOS build produces an offline app by rendering parameter-free `GET` pages
that return HTML and bundling their navigation data with the client output and
your `static/` files. Non-HTML responses are skipped. Routes with parameters
and features that need a live server — forms, sessions, API routes, and stores —
are not available in the built app.

`ios-device` builds for `arm64`, signs the app, and installs and launches it on
a paired iPhone. Signing requires an Apple Development certificate and a
provisioning profile for the bundle identifier; Primate discovers both and
reports what is missing when it cannot.

`ios.plist.info` sets the Info.plist of the app — `name`, `bundleIdentifier`,
`version` and `build` as shortcuts, any other key verbatim — merged over the
defaults a bundle needs to launch. See [Building] for the full configuration.

[Building]: /docs/building#ios-apps

## Backend SDK updates

Primate 0.45 pairs with the Go `v0.7.0` module and Python and Ruby `0.7.0`
packages. These are separate backend SDK versions, not the Primate npm adapter
versions. Upgrade the matching SDK when upgrading an application's backend.

The Go SDK's canonical module path changes from `github.com/primate-run/go` to
`primate.run/go`. Existing Go applications should update their module
requirement and imports:

```bash
go get primate.run/go@latest
go mod tidy
```

```go
// Before
import "github.com/primate-run/go/route"

// After
import "primate.run/go/route"
```

The Go SDK now requires Go 1.27 or later. The Ruby gem and Python package remain
named `primate-run`; existing Ruby `require "primate/..."` paths and Python
`primate` imports do not change.

The Go, Python, and Ruby SDKs no longer bundle their separate Pema
implementations. Their request bags retain direct value access, but remove the
Pema-specific `Parse` or `parse` methods. Before upgrading, remove imports of
the backend SDK Pema modules and replace request-bag parsing with explicit value
access plus the validation library appropriate for your application.

Session reads and writes are now asynchronous Store operations. Await
`session.create()`, `get()`, `try()`, `set()` and `destroy()` in TypeScript and
JavaScript routes; Python session methods are coroutines, Go routes use
`s := session.From(request)` and handle returned errors, and Ruby methods wait
for their JS promises. Operations join an active transaction on the same
database instance. Rolled-back creation or destruction does not send a cookie;
a committed change can still be attached to an error response. Outside a
transaction, an awaited write commits independently, and HTTP delivery cannot
be atomic with a SQL commit.

Route paths now have one lowercase identity across backends. Source files keep
their exact names: `Route.js` maps to `/route`, `ExtendedRoute.kt` maps to
`/extendedroute` (not `/extended-route`), and `extended-route/Index.kt` maps to
`/extended-route`. Static matching is case-insensitive, while dynamic values
retain their spelling. A build now rejects files that resolve to the same
lowercase route, even across extensions or HTTP methods. Before upgrading,
rename or remove case-only duplicates and route/index conflicts; filenames in
collision diagnostics preserve their original case.

The Python SDK now requires Python 3.14 or later, and the Ruby SDK requires Ruby
4.0 or later. Upgrade those runtimes before installing the corresponding 0.45
backend SDK releases.

## Store sequence removal

Primate 0.45 removes `.sequence()` from Pema unsigned integers and removes
framework-managed Store field numbering. Applications using this API in 0.44
must replace those declarations with ordinary unsigned fields (such as `p.u32`)
and explicitly supply their values before upgrading. Choose and verify an
application-owned numbering strategy appropriate to the workload; Primate does
not replace the allocator with another automatic mechanism.

Back up and inspect the existing `__primate_sequences` table or MongoDB
collection before switching writers. Its durable last-issued numbers may exceed
the maximum still present in your Store table if rows were deleted. Preserve
that high-water information when moving to application-managed numbering;
`MAX(number)` alone does not prevent reuse. Stop or fence old writers during the
cutover. Primate will not drop, update, or migrate existing sequence-counter
storage in 0.45. Only remove it yourself after confirming no prior writer needs
it and your new allocator has retained all necessary high-water values. Native
generated primary keys and UUIDs are unaffected.

## In-process tests

The new `primate/test` harness builds and initializes the real application,
then sends requests through its normal request-to-response pipeline without
binding a network port:

```ts
import test from "primate/test";

await using app = await test(import.meta.dirname);
const response = await app.request("https://example.test/api/items");
```

Use it to test routing, hooks, request data and schemas, static assets,
response conversion, and error handling. Startup hooks still run, so configure
test dependencies and dispose each harness. For WebSockets, TLS, timeouts, and
other transport behavior, use a served application or browser fixture instead.
See [Testing] and the [`primate/test` API reference] for details.

[Testing]: /docs/testing
[`primate/test` API reference]: /api/test

## API references

The [API overview] now leads to references for [Stores], [routes], [requests],
and [responses], as well as [configuration], [module lifecycle], and the
[application facade]. References for [sessions], [i18n], [navigation], and
[events] make the rest of the framework easier to explore. The API area also
includes the [`primate` changelog], starting with the 0.44.0 release history.

The website also has a refreshed design across the homepage, documentation,
guides, and blog, with clearer navigation, more readable examples, and a more
consistent light and dark appearance. On documentation pages, the sidebar now
stops before the footer.

Builds now reject `route.hook()` exports outside `+hook` files instead of
silently omitting them. The application guide also uses `app.views.get()` in
place of obsolete `app.view()` examples. Route exports now expose only supported
operations; typed HTTP methods and route behavior are unchanged.

## Native add-on route validation fix

Production route validation now retains native add-on resolution, fixing builds
that failed with `No loader is configured for ".node" files` when a route
imported packages such as `@resvg/resvg-js`. Declaration checks remain enabled,
and native bindings still ship with the production output in `build/native/`.

Angular client navigation also initializes with Angular 22.2.6, including
client-only rendering and hydration.

## Node.js 26 minimum

Primate now requires Node.js 26 or later. Upgrade Node environments before
moving an application to Primate 0.45. Bun and Deno remain supported.

## Deprecation diagnostics

`primate update` now shows guidance for the packages in your application. Use
`primate update --all` for every package; API names are highlighted in a
terminal and stay backticked in plain output. Use `primate update --json` for
scripts.

Primate can now report deprecated API use with `app.log.deprecate()`. Each
diagnostic names the supported replacement and appears every time the deprecated
operation runs. Calls made during a build are identified separately so build
tooling can enforce them, while runtime warnings remain warnings. Interactive
terminals show deprecations in orange; redirected and `NO_COLOR` output stays
plain and script-friendly.

Use `primate build --strict` to make deprecations actually called during the
build fail with a nonzero exit status. Strict mode does not scan route handlers
for references and does not turn later runtime warnings into failures.

Request-scoped values now live under `request.context`: use
`request.context.has()`, `try()`, `get()`, `set()`, and `delete()`. The direct
request methods remain functional deprecated aliases and warn on every actual
call. Move those calls to `request.context` when upgrading.

Application configuration now uses the `primate/app` factory. Replace imports
from `primate/config` with `primate/app`; the old entrypoint remains functional
but emits a deprecation each time its factory is called. Ordinary builds report
that use and continue, while `primate build --strict` fails when configuration
evaluation calls the deprecated factory.

The `primate/AppFacade` type-only entrypoint is removed. Replace
`import type AppFacade from "primate/AppFacade"` with
`import type { AppFacade } from "primate/app"` for typed helpers.

[API overview]: /api
[quickstart]: /docs/quickstart
[Stores]: /api/store
[routes]: /api/route
[requests]: /api/request
[responses]: /api/response
[configuration]: /api/app
[module lifecycle]: /api/module
[application facade]: /api/app
[sessions]: /api/session
[i18n]: /api/i18n
[navigation]: /api/navigate
[events]: /api/events
[`primate` changelog]: /api/changelog
