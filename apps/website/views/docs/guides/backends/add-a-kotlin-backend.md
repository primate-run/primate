---
title: Add a Kotlin backend
---

Add Kotlin routes with the `@primate/kotlin` module. Primate compiles your
Kotlin/Wasm routes and loads them alongside other backend routes.

!!!
Use JDK 25 or later with current compatible Gradle and Kotlin releases. The
Kotlin SDK `run.primate:kotlin` is published on Maven Central.
!!!

---

### 1) Install

Add the Primate adapter to your app and generate a Gradle wrapper. You need an
installed Gradle once to generate the wrapper; subsequent builds use
`./gradlew`. Add Maven Central as the SDK repository.

[s=guides/backends/add-a-kotlin-backend/install]

---

### 2) Configure Gradle

Set up a Kotlin Multiplatform `wasmJs` executable. Include both `routes` and
Primate's generated `.primate-kotlin/src` directory as Kotlin sources. Add the
published Kotlin SDK as a dependency.

[s=guides/backends/add-a-kotlin-backend/gradle]

---

### 3) Configure Primate

Load the adapter in Primate's app configuration.

[s=guides/backends/add-a-kotlin-backend/configure]

---

### 4) Write a route

Declare a unique package and a `main` function that registers the route.
`routes/hello/Index.kt` serves `GET /hello`.

Run `npx primate dev` from the app directory to start development, then visit
`/hello`. Primate uses the application's Gradle wrapper and manages development
compilation automatically.

For requests, responses, and sessions, see the [Kotlin backend reference],
[backend languages] and [Response API].

[s=guides/backends/add-a-kotlin-backend/write-a-route]

[Kotlin backend reference]: /docs/kotlin
[backend languages]: /docs/backend
[Response API]: /api/response
