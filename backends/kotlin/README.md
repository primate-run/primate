# Primate Kotlin/Wasm SDK

This directory contains the Kotlin/Wasm SDK published as
`run.primate:kotlin`. The TypeScript adapter is in `packages/kotlin`.

The build uses the first-party Kotlin `wasmJs` target. The focused application
fixture consumes the local SDK project from `sdk/`.

```sh
flog run --workspace @primate/kotlin-sdk build
flog run --workspace @primate/kotlin-sdk lint
flog run --workspace @primate/kotlin-sdk test
```

These commands use a digest-pinned Gradle 9.2.1/JDK 21 container through
`gradle.sh`; Gradle and a JDK do not need to be installed on the host.

The real Primate boundary suite builds the adapter and app:

```sh
flog run --workspace @primate/kotlin build
flog run --workspace @primate/kotlin lint
flog run --workspace @app/kotlin build
flog run --workspace @app/kotlin test
```

The app tests interleave suspended Kotlin requests while checking Core request,
transaction, and session context. They load the staged compiler support and
Wasm bytes through Primate, construct handlers from executed SDK registry
metadata, and cover bootstrap, routing, response, session, and error behavior.

See [PUBLISHING.md](PUBLISHING.md) for gated Maven release steps.
