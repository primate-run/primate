---
title: Add a Kotlin backend
---

Add Kotlin routes with the `@primate/kotlin` module. Primate compiles your
Kotlin/Wasm routes and loads them alongside other backend routes.

!!!
Use JDK 21, Kotlin 2.4.21, and a Gradle 9.2.1 wrapper. The Maven SDK
`run.primate:kotlin` is staged for the coordinated 0.45 release; it is not yet
available from Maven Central. Until that release, use the repository's Kotlin
fixture to try the SDK rather than treating the coordinate below as published.
!!!

---

### 1) Install

Add the Primate adapter to your app and generate a Gradle wrapper. You need an
installed Gradle once to generate the wrapper; subsequent builds use
`./gradlew`. Add Maven Central as the SDK repository. Once the SDK is published,
use the version announced with the matching Primate release.

[s=guides/backends/add-a-kotlin-backend/install]

---

### 2) Configure

Set up a Kotlin Multiplatform `wasmJs` executable. Include both `routes` and
Primate's generated `.primate-kotlin/src` directory as Kotlin sources. The
Gradle SDK coordinate below is the planned 0.45 version, **not a released
artifact**; check the published version before using it.

[s=guides/backends/add-a-kotlin-backend/gradle]

Load the adapter in Primate's app configuration.

[s=guides/backends/add-a-kotlin-backend/configure]

---

### 3) Write a route

Declare a unique package and a `main` function that registers the route.
`routes/hello/Index.kt` serves `GET /hello`.

[s=guides/backends/add-a-kotlin-backend/write-a-route]

Run `npx primate dev` from the app directory to start development, then visit
`/hello`. Primate uses the application's Gradle wrapper and automatically
starts and stops its private Gradle Tooling helper as needed. You do not start
or manage a Java service. Production builds use the normal Gradle command path.

For requests, responses, and sessions, see the [Kotlin backend reference],
[backend languages] and [Response API].

[Kotlin backend reference]: /docs/kotlin
[backend languages]: /docs/backend
[Response API]: /api/response
