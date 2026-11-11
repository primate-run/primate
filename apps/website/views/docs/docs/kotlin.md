---
title: Kotlin backend
---

# Kotlin

Primate compiles ordinary Kotlin route files with Kotlin/Wasm. Handlers may
suspend, use Kotlin coroutines, access requests and sessions, and return Kotlin
values directly.

For a first route and configuration, follow [Add a Kotlin backend]. The SDK
coordinate shown below is planned for 0.45 and must be confirmed against the
published Maven version before installing; it is not yet on Maven Central.

[Add a Kotlin backend]: /guides/backends/add-a-kotlin-backend

## Setup

Install the Primate adapter:

```bash
npm install @primate/kotlin
```

Install JDK 21 and create a Gradle wrapper. Configure a Kotlin Multiplatform
`wasmJs` executable in `build.gradle.kts`:

```kotlin
@file:OptIn(org.jetbrains.kotlin.gradle.ExperimentalWasmDsl::class)

plugins {
  kotlin("multiplatform") version "2.4.21"
}

layout.buildDirectory = file(".primate/kotlin-build")

kotlin {
  wasmJs {
    nodejs()
    binaries.executable()
  }

  sourceSets.wasmJsMain {
    kotlin.srcDir("routes")
    kotlin.srcDir(".primate-kotlin/src")
    dependencies {
      implementation("run.primate:kotlin:0.14.0")
      implementation(
        "org.jetbrains.kotlinx:kotlinx-coroutines-core:1.11.0",
      )
    }
  }
}
```

Add Maven Central to `settings.gradle.kts`, then enable the adapter:

```ts
import kotlin from "@primate/kotlin";
import app from "primate/app";

export default app({
  modules: [kotlin()],
});
```

The adapter generates application bootstrap source in `.primate-kotlin`.
During development it automatically starts one private Gradle Tooling API
helper for the application and reuses its project connection to run
`compileDevelopmentExecutableKotlinWasmJs`. The helper is packaged with the
adapter; it is not a service to install or configure. It uses the application's
Gradle wrapper to discover the exact Gradle installation and JVM, starts only
when compilation is first required, and stops with the Primate process. Builds
and tests use `compileProductionExecutableKotlinWasmJs` through the ordinary
command path and never start the helper.

Both modes produce one application-wide Wasm module. Gradle performs
incremental source compilation; the generated source is only rewritten when
the route tree changes. Primate does not enable Gradle's configuration cache.
Applications that want it must opt in through their own Gradle configuration,
for example with `org.gradle.configuration-cache=true` in
`gradle.properties`.

The adapter watches routes, conventional `src` and `buildSrc` sources, and
Gradle build/settings/properties files. Use the `inputs` option to list every
source or configuration path when a project uses a different layout. Use
`command`, `bootstrap`, or `artifacts` when its production Gradle command or
output layout also differs. Use `developmentCommand` and
`developmentArtifacts` to override the corresponding development settings.
Custom command or artifact settings use the command path unless a compatible
`developmentToolingCommand` is also explicitly configured. Set
`developmentTooling: false` to select the command path directly. If an
automatic Tooling helper fails, Primate restarts it once and then reports the
failure; it does not silently switch compilation mechanisms.

The reused connection improves warm development builds, but does not make
Kotlin compilation instantaneous. In a matched 0.45 fixture run using the same
Gradle 9.2.1 distribution, cache, project, executable task, and host, five warm
route edits through Tooling took 2.5–3.6 seconds (2.53-second median). Five
edits through an ordinary warmed Gradle CLI/daemon took 3.7–4.3 seconds
(3.87-second median). Tooling saved about 1.34 seconds at the median in this
run. Cold starts took 27.3 seconds through Tooling and 24.0 seconds through the
CLI; graceful shutdown took 0.82 seconds and 0.02 seconds respectively. The
Tooling helper used about 213 MB RSS, in addition to roughly 522 MB for its
Gradle provider and 1007 MB for the Kotlin compiler daemon. The warmed CLI used
roughly 501 MB and 960 MB for its corresponding daemons. These measurements are
environment specific; project size, Gradle configuration, caches, and the
installed JDK will change them.

## Routes

Each `.kt` route declares a package and a `main` function that registers one or
more handlers. The package must be unique within the application.

```kotlin
// routes/extended-route/Index.kt
package routes.extended_route

import run.primate.Route

fun main() {
  Route.get { "Hello from Kotlin" }
}
```

This file serves `/extended-route`. Route paths use Primate's shared lowercase
filesystem policy: no Kotlin-specific aliases or case conversion are added.
Dynamic directories work normally; for example,
`routes/users/[id]/Index.kt` matches `/users/42`.

`Route` supports `get`, `post`, `put`, `delete`, `patch`, `head`, `connect`,
`options`, and `trace`. Pass a content type before the handler when required:

```kotlin
Route.post("application/json") { request ->
  mapOf("body" to request.bodyText())
}
```

## Requests

Handlers receive a `Request` with these properties and functions:

- `method`, `url`, and `pathname`;
- nullable indexed `query`, `path`, `headers`, and `cookies` bags;
- suspending `bodyText()`;
- `session` for suspending session operations.

```kotlin
Route.get { request ->
  mapOf(
    "id" to request.path["id"],
    "search" to request.query["q"],
    "agent" to request.headers["user-agent"],
    "session" to request.cookies["session_id"],
    "pathname" to request.pathname,
  )
}
```

Missing bag entries return `null`. Query, path-parameter, and header lookup use
Primate's case-normalized keys; cookie names remain case-sensitive.

Primate preserves request and transaction context when a handler resumes after
Kotlin coroutine suspension or a host Promise.

## Responses

See the [cross-language response examples](/docs/responses) for equivalent
Go, Python, Ruby, Kotlin, and JS/TS routes.

Return strings, booleans, numbers, lists, maps with string keys, or `null`.
These become normal Primate responses. Kotlin `Long` and `ULong` values must fit
JavaScript's safe integer range.

The Kotlin SDK supports explicit abort, binary, error, JSON, null, redirect,
SSE, text, view, and WebSocket responses. SSE sources and WebSocket callbacks
use live handles across the Wasm boundary; Core owns the actual stream and
socket transport. `Response.Page(props, options)` renders the page collocated
with the current route, such as `Index.svelte` beside `Index.kt`; both maps
default to empty. Deferred page props are not available in Kotlin.
Add the appropriate frontend module (for example, `@primate/svelte`) to the
app configuration **after** `kotlin()` so the `.kt` route wins when both files
share the `Index` basename. This does not change existing Kotlin apps unless
they opt in to collocated pages.
The SSE callback infers its source type; when storing a source, use
`Response.SSE.Source`. WebSocket callbacks use `Response.WS.Actions`,
`Response.WS.Message`, and `Response.WS.Socket`.

Use the response types for explicit responses:

```kotlin
import run.primate.Response

Route.get { Response.Redirect("/login", 307) }
Route.post { Response.Error("Invalid input", 422) }
Route.get { Response.View("profile.svelte", mapOf("name" to "Ada")) }
```

## Sessions

Session data is an ordinary `Map<String, Any?>`; JSON wire details remain
internal to the SDK. All operations suspend and must be called from a suspending
handler.

```kotlin
Route.post { request ->
  request.session.create(mapOf("userId" to 42))
  request.session.get()
}
```

Available operations are `create`, `get`, `tryGet`, `set`, and `destroy`.
They use Primate's configured session store and join an active transaction on
the same database. Rolled-back lifecycle changes do not emit a session cookie.

## Build requirements

Primate 0.45 supports Kotlin 2.4.21, Gradle 9.2.1, JDK 21, and
`kotlinx-coroutines` 1.11.0. Production route execution is supported on Node,
Bun, and Deno.

[Documentation]: https://kotlinlang.org/docs/wasm-overview.html
