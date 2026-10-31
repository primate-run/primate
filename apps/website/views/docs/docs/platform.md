---
title: Supported platforms
---

# Platforms

Primate runs on **Node**, **Bun**, and **Deno** via `rcompat`. It avoids
runtime-specific APIs and abstracts differences via `rcompat`. You build
and run with your chosen runtime, and target **Web** or **Native**.

## Why `rcompat`

Using `rcompat` keeps apps portable and future-proof:

* No vendor lock-in to a single runtime
* One codebase, three runtimes
* Unified stable interfaces insulate you from runtime churn
* Matches Primate's stance elsewhere (frontend, backend, database agnostic)

## Run

### Dev

```bash
# Node
npx primate

# Bun
bunx --bun primate

# Deno
deno run -A npm:primate
```

### Build

```bash
# Node
npx primate build

# Bun
bunx --bun primate build

# Deno
deno run -A npm:primate build
```

The command exits nonzero when compilation, migration artifact generation, or
another build step fails, so CI and deployment scripts can stop immediately.
It also evaluates route declarations once in an isolated, time-limited process
to catch errors such as a body schema without `contentType`. This does **not**
start the application server or invoke route handlers, serve hooks, or
migrations. Route modules and their imports are trusted application code:
top-level initialization can perform I/O and must work on the build host,
including when building for a different runtime. The validator uses the build
host's runtime conditions; target-specific declarations still need testing on
their target runtime.

### Serve a Build

```bash
# Node
npx primate serve

# Bun
bunx --bun primate serve

# Deno
deno run -A npm:primate serve
```

### Update guidance

Run `primate update` from an application to inspect its installed Primate
version and print the required steps for the immediate next stable release
line:

```bash
npx primate update
```

The command is read-only. It does not install packages, edit application files,
run migrations or execute instructions downloaded from the upgrade guide. It
never skips release lines; after completing one update, run it again for the
next transition. Network and invalid-guide failures are reported explicitly
rather than being interpreted as proof that the application is current.

## Unified APIs with `rcompat`

Prefer `rcompat` packages over runtime-specific APIs.

### Filesystem

```ts
import fs from "@rcompat/fs";

const base = fs.ref("static");
const file = base.join("logo.svg");
```

### HTTP Status

```ts
import http from "@rcompat/http";

return new Response("ok", { status: http.Status.OK });
```

### MIME Types

```ts
import http from "@rcompat/http";

const known = http.MIME.TEXT_PLAIN;  // "text/plain"
const byExt = http.toMIME(".svg");  // "image/svg+xml"
```

## Runtime Support

Primate aims for complete interoperability across various runtimes
and targets. In the table below, some cells are left blank where
a platform has not yet been wired up.

### Build Targets

| Target                | Node | Deno | Bun |
| --------------------- | ---- | ---- | --- |
| Web                   | ✓    | ✓    | ✓   |
| Desktop (linux-x64)   |      |      | ✓   |
| Desktop (darwin-x64)  |      |      |     |
| Desktop (darwin-arm64)|      |      |     |
| Desktop (windows-x64) |      |      | ✓   |

### Backends

| Backend      | Node | Deno | Bun (web) | Bun (native) |
| ------------ | ---- | ---- | --------- | ------------ |
| [Go]         | ✓    | ✓    |           |              |
| [Python]     | ✓    | ✓    |           |              |
| [Ruby]       | ✓    |      |           |              |
| [TypeScript] | ✓    | ✓    | ✓         | ✓            |

### Databases

| Database     | Node | Deno | Bun (web) | Bun (native) |
| ------------ | ---- | ---- | --------- | ------------ |
| [MongoDB]    | ✓    | ✓    | ✓         |              |
| [MySQL]      | ✓    | ✓    | ✓         |              |
| [PostgreSQL] | ✓    | ✓    | ✓         |              |
| [SQLite]     | ✓    |      | ✓         | ✓            |

[Go]: /docs/backend/go
[Python]: /docs/backend/python
[Ruby]: /docs/backend/ruby
[TypeScript]: /docs/backend/typescript
[MongoDB]: /docs/database/mongodb
[MySQL]: /docs/database/mysql
[PostgreSQL]: /docs/database/postgresql
[SQLite]: /docs/database/sqlite
