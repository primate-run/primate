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
The pinned image lacks `libatomic.so.1`, which its downloaded Node runtime
requires. Both the command launcher and persistent Tooling helper mount the
host's `/usr/lib/libatomic.so.1` into the container; that file must exist on
the Podman host.
The launcher runs as the invoking host UID and primary GID. Its mounted home and
Gradle cache default to
`${XDG_CACHE_HOME:-$HOME/.cache}/primate-kotlin-gradle`, or to
`PRIMATE_KOTLIN_GRADLE_CACHE` when set. Command builds and the persistent
development Tooling helper reuse that same host-owned cache.

Older launcher versions could leave generated directories owned by a rootless
Podman subordinate ID. Do not recursively change ownership across the checkout.
After confirming that they contain no work to preserve, remove only affected
generated paths such as `backends/kotlin/.gradle`, `backends/kotlin/.kotlin`,
`backends/kotlin/sdk/build`, `apps/kotlin/.primate-kotlin`,
`apps/kotlin/.primate/kotlin-build`, and the configured Kotlin Gradle cache. If
normal removal is denied, enter the rootless user namespace with
`podman unshare` to remove those exact paths, then rerun the build; the launcher
recreates them as the invoking user. A non-writable reused cache is rejected
with its path rather than repaired automatically.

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
