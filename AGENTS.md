# Agent Instructions

## Repopack workflow

- Run `rp bootstrap` when entering this checkout.
- Use `rp` for project and task state; prefer `rp --json ...` when parsing command output.
- Use the canonical Repopack Git remote reported by `rp bootstrap` for task branches.
- In this checkout, `origin` should point to Repopack. GitHub may exist as a fallback remote named `github`, but do not push or pull task work there unless explicitly asked.
- Work only on Repopack task branches. Do not commit directly to `master` or release branches such as `0.40`.
- For non-`master` work, create tasks with the correct base, for example `rp task create --base 0.40 ...`.
- Submit tasks with `rp task submit`; Repopack performs server-side merges into the task target branch.
- Do not merge task branches locally unless explicitly instructed.

## Git safety

- Preserve existing user changes. Inspect `git status --short --branch` before switching branches or editing.
- Do not run destructive commands such as `git reset --hard`, broad `git checkout -- ...`, or recursive deletes unless explicitly requested.
- If local changes block a checkout, ask or stash them with a clear message before continuing.

## Package manager and commands

- This is a `pnpm` workspace.
- Use `nub` as the drop-in replacement for `pnpm`.
- Keep `pnpm-workspace.yml` in order to preserve compatibility with `pnpm`.
- Common root commands:
  - `nub --no-color run build:packages`
  - `nub --no-color run test:packages`
  - `nub --no-color run --filter @primate/core build`
  - `nub --no-color run --filter @primate/core test`
  - `nub --no-color run build:apps`
  - `nub --no-color run test:apps`
- Prefer focused package tests/builds for the files you changed, then mention exact verification commands in the task submission.
- Use `nub --no-color install --lockfile-only` when a package manifest change may require lockfile updates.

## Code conventions

- Prefer `@rcompat/is` predicates over native type checks when an equivalent predicate exists, for example `is.array(value)` instead of `Array.isArray(value)`.

## `@primate/core` dependencies

- The only packages that may be declared as direct dependencies of
  `@primate/core` are `@rcompat/*` packages, `esbuild`, and `pema`. This applies
  to `dependencies`, `devDependencies`, `optionalDependencies`, and
  `peerDependencies`.
- Do not add or import another third-party package in Core. For example,
  `@jridgewell/trace-mapping`, `lodash`, and runtime-specific compatibility
  packages are not allowed. Do not import a package merely because it is
  available transitively.
- Do not add dependencies on other `@primate/*` workspace packages. Core is the
  lower-level package. `pema` is its only permitted non-`@rcompat` workspace
  dependency.
- Use an existing `@rcompat/*` package when it owns the required portable
  capability. If no suitable abstraction exists, add and publish it in rcompat
  first rather than implementing runtime compatibility through a new Core
  dependency. Allowed examples include `@rcompat/fs` for filesystem access,
  `@rcompat/is` for predicates, and `@rcompat/source-map` for source-map
  consumption once that package is published.
- The `@rcompat/*` allowlist does not make every export browser-safe. Check the
  dependency's `exports` conditions and import a browser-compatible entrypoint
  from client-reachable Core code.
- `esbuild` is allowed for Core's build and bundling implementation. `pema` is
  allowed for schemas and validation. Do not use either as a general substitute
  for unrelated functionality.
- Runtime-native imports such as `node:*`, `bun:*`, and Deno APIs are not npm
  dependencies, but they still require care. They may appear only in
  server-only code and only when all supported target runtimes provide the
  required compatibility. Prefer `@rcompat/*` whenever behavior differs. Code
  reachable from browser exports or client bundles must use browser-safe
  imports and must not pull in server-native modules.
- Any exception requires explicit maintainer approval and an update to this
  policy before changing Core's manifest or imports. Approval for a feature is
  not implicit approval for a new dependency.
- When adding an allowed Core dependency or a new import from one, run the
  focused Core build, tests, and lint. Refresh dependency metadata with
  `nub --no-color install --lockfile-only` for manifest changes. Also exercise affected
  server paths on Node, Bun, and Deno, and verify a browser/client build when
  the import can reach browser code. For build-system changes, verify a
  production application build and inspect it for unintended external runtime
  imports.

## Release branches and versions

- `master` may track prerelease work for the next Primate line.
- Patch releases may need to target maintenance branches such as `0.40`; do not assume version bumps belong on `master`.
- For npm patch work, confirm the target branch and currently published version before changing package versions.

## Website deployment

- The Repopack website app is `web`.
- Its Containerfile is `apps/website/Containerfile`.
- The public app URL is `https://primate-web.repopack.app`.
- If deploying, ensure the app source branch contains the Containerfile, run `rp app deploy web`, and verify the public URL returns HTTP 200.
