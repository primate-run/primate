---
title: "Primate 0.45: Kotlin, SQL transactions and in-process tests"
epoch: 1793793600000
author: terrablue
---

Primate 0.45 brings transactions to SQL stores. Work across multiple stores can
commit together or roll back together, with locking reads for changes that
depend on current data. This draft also introduces in-process request testing
and a broader API reference.

## Node.js 26 minimum

Primate now requires Node.js 26 or later. Node.js 26 is an LTS release and
provides the native typed-array hexadecimal APIs used by UUIDv7 generation and
MySQL UUID conversion. Upgrade Node environments to 26 or later before moving
an application to Primate 0.45. Bun and Deno continue to support these APIs.

## Deprecation diagnostics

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

## Kotlin/Wasm backend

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

The adapter generates the application registry from the complete route tree,
invokes Gradle incrementally, and stages Kotlin's compiler-produced Wasm and
JavaScript support files. Registry metadata comes from executed Kotlin code, so
all Primate HTTP methods, content types, repeated filenames, and dynamic routes
work without source-pattern inference.

Development uses Kotlin's application-wide development executable while builds
and tests retain its production executable. This keeps one Wasm module in both
modes while reducing the work required after a route edit. Primate now starts
and owns one development-only Gradle Tooling API helper per running Kotlin
application. It discovers the wrapper's exact Gradle and JVM installations,
reuses one project connection, and shuts down with the application; there is no
separate service or helper for users to install.

The repository's digest-pinned Podman fixture runs both command builds and the
Tooling helper as the invoking developer, with one host-owned persistent Gradle
home. Generated SDK, application, and cache files therefore remain cleanable
without elevated privileges.

The helper does not opt the project into Gradle's configuration cache. Custom
compiler commands and artifact layouts stay on the command path unless a
compatible Tooling launcher is explicitly configured, and a failed Tooling
attempt is reported rather than silently falling back. In a matched fixture run
using the same Gradle distribution, cache, project, executable task, and host,
five warm edits through Tooling took 2.5–3.6 seconds (2.53-second median), while
five edits through an ordinary warmed Gradle CLI/daemon took 3.7–4.3 seconds
(3.87-second median). Tooling saved about 1.34 seconds at the median. Its cold
start cost 27.3 seconds versus 24.0 seconds for the warmed-CLI path, and its
graceful shutdown took 0.82 seconds versus 0.02 seconds. The helper used about
213 MB RSS in addition to roughly 522 MB for its Gradle provider and 1007 MB
for the Kotlin compiler daemon; the CLI's corresponding daemons used roughly
501 MB and 960 MB. These are environment-specific measurements rather than
sub-second reload guarantees.

The SDK exposes requests, redirects, errors, views, and suspending sessions with
ordinary Kotlin maps. Request, transaction, and session context remains attached
after coroutine suspension and host Promises. The same production artifact runs
on Node, Bun, and Deno. See the [Kotlin backend guide] for setup and API details.

[Kotlin backend guide]: /docs/kotlin

!!!
If you're new to Primate, we recommend reading the [quickstart] page to get
started.
!!!

[quickstart]: /docs/quickstart

## SQL transactions

PostgreSQL, MySQL, Oracle, and SQLite stores can share a transaction
when they use the same database instance. There is no need to change imported
store modules or pass a transaction to every call. For example, lock an account
before checking its balance, then write the transfer and new balance together:

```ts
await using tx = await db.transaction();

const account = await Account.lock(id);

if (account.balance < amount) {
  throw new Error("Insufficient funds");
}

await Transfer.insert({ accountId: id, amount });
await Account.update(id, {
  set: { balance: account.balance - amount },
});

await tx.commit();
```

`db.transaction()` starts the transaction; Primate does not start one around
each request or store call. `await tx.commit()` saves all its changes. If the
scope ends without a commit, `await using` waits for rollback before the
surrounding error handler runs. Nested transactions on the same database are
rejected, and work that outlives the scope fails rather than silently running
outside the transaction.

PostgreSQL, MySQL, and Oracle provide held row locks with their native
lock strengths. SQLite uses a database-wide `BEGIN IMMEDIATE` fence, so its
`Store.lock()` returns the requested row under that fence rather than claiming
a row-level lock. MemoryDB, JSONDB, and MongoDB do not support this transaction
API. See the [Store transaction reference] for lifecycle, errors, and backend
details.

[Store transaction reference]: /api/store#sql-transactions

## Backend SDKs move into the Primate monorepo

The Go backend SDK is now maintained alongside Primate under `backends/go`.
Its canonical module path changes from `github.com/primate-run/go` to
`primate.run/go`, keeping framework and backend changes in one reviewed source
tree. Existing Go applications should update their module requirement and
imports:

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

Primate's Go fixture uses the in-tree module directly during development and
tests. Released versions are delivered as immutable Go module proxy artifacts
from `primate.run`, with each release tied to its exact monorepo revision.
The Go SDK and application fixture now require Go 1.27 or later.

The Ruby SDK is now maintained in the same source tree under `backends/ruby`.
The public gem remains `primate-run`, and existing `require "primate/..."`
paths do not change. Monorepo development and backend tests use the in-tree gem
directly, keeping Ruby bridge changes aligned with the framework release.

The Python SDK has likewise moved under `backends/python`. The published
package remains `primate-run`, and applications continue to import `primate`.
Primate's Python fixture builds and installs the in-tree package for development
and tests, while releases remain normal immutable Python package artifacts.

The Go, Python, and Ruby SDKs no longer bundle their separate Pema
implementations. Their request bags retain direct value access, but remove the
Pema-specific `Parse` or `parse` methods. Before upgrading, remove imports of
the backend SDK Pema modules and replace request-bag parsing with explicit value
access plus the validation library appropriate for your application.

Session reads and writes are now asynchronous Store operations. Await
`session.create()`, `get()`, `try()`, `set()` and `destroy()` in TypeScript and
JavaScript routes; Python session methods are coroutines, Go routes use
`s := session.From(request)` and handle returned errors, and Ruby methods wait
for their JS promises. The Go capability stays bound to its request even when
the native scheduler resumes a goroutine after a timer. Operations join an active
transaction on the same database instance. Rolled-back creation or destruction
does not send a cookie; a committed change can still be attached to an error
response. Outside a transaction, an awaited write commits independently, and
HTTP delivery cannot be atomic with a SQL commit.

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
includes the [`primate` changelog], starting with the verified 0.44.0 package
release history.

The website also has a refreshed design across the homepage, documentation,
guides, and blog, with clearer navigation, more readable examples, and a more
consistent light and dark appearance. On documentation pages, the sidebar now
stops before the footer.

Builds now reject `route.hook()` exports outside `+hook` files instead of
silently omitting them. The application guide also uses `app.views.get()` in
place of obsolete `app.view()` examples. Route exports now expose only supported
operations; typed HTTP methods and route behavior are unchanged.

## iOS apps

Native apps can now target iOS. `primate dev --target=ios` boots an iOS
Simulator and shows your app in it while the development server keeps running on
your machine, so live reload works the same way it does in a desktop window.

```bash
bunx --bun primate dev --target=ios
bunx --bun primate build --target=ios          # offline simulator app
bunx --bun primate build --target=ios-device   # signed for a paired iPhone
```

A build has no server to run: Bun has no iOS runtime, so the build renders every
parameter-free `GET` page — a route that answers something other than HTML, a
JSON endpoint say, is skipped rather than shipped — records the navigation
payload the client router asks for, copies the client build output and your
`static/` files, and serves all of it from the app bundle through a custom
scheme handler. Navigation stays client-side and works offline. Routes with
parameters and anything that needs a live server — forms, sessions, API routes,
stores — are not part of an iOS build.

`ios-device` builds for `arm64` and signs the app the way Xcode does: the
entitlements of a matching provisioning profile, the profile embedded in the
bundle, and `codesign --generate-entitlement-der`. It then installs and launches
the app on the paired iPhone. Signing needs an Apple Development certificate and
a provisioning profile for the bundle id; Primate finds both, and tells you what
is missing when it cannot.

`ios.plist.info` sets the Info.plist of the app — `name`, `bundleIdentifier`,
`version` and `build` as shortcuts, any other key verbatim — merged over the
defaults a bundle needs to launch. See [Building] for the full configuration.

[Building]: /docs/building#ios-apps

[API overview]: /api
[Stores]: /api/store
[routes]: /api/route
[requests]: /api/request
[responses]: /api/response
[configuration]: /api/config
[module lifecycle]: /api/module
[application facade]: /api/app-facade
[sessions]: /api/session
[i18n]: /api/i18n
[navigation]: /api/navigate
[events]: /api/events
[`primate` changelog]: /api/changelog
