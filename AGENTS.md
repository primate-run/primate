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

## Scope discipline

- Before materially expanding the agreed task with review blockers,
  compatibility work, documentation, migration guidance, policy changes, or
  follow-up requirements, ask the user or maintainer for authorization. In
  reviews, distinguish in-scope defects from optional adjacent work and do not
  block approval on adjacent work without asking.
- If scope is narrowed, promptly correct prior direction and do not reintroduce
  the expansion. Existing mandatory policies still apply; ask before applying
  them in a way that would materially expand the agreed task.

## Package manager and commands

- This is a Flog workspace. Use a reviewed Flog 0.1.x release compatible with
  the `devEngines` range in the root `package.json` for dependency and workspace
  commands. Record the exact patch release used for reproducible verification.
- Keep `flog.lock` synchronized with package manifest changes.
- Common root commands:
  - `flog run build:packages`
  - `flog run test:packages`
  - `flog run --workspace @primate/core build`
  - `flog run --workspace @primate/core test`
  - `flog run build:apps`
  - `flog run test:apps`
- Prefer focused package tests/builds for the files you changed, then mention exact verification commands in the task submission.
- Use `flog lock` when a package manifest change requires lockfile reconciliation.

## Lint policy

- a task may NOT introduce new lint issues (errors/warnings).
- Run the narrowest lint command covering changed code. If a scope already has
  findings, compare with the task base and fix every newly introduced finding;
  unrelated pre-existing findings are not part of the task.
- Temporarily do not use the slow root `flog run lint` (`eslint .`) as a task
  gate until fast `flog lint` lands. Record when changed files are not covered
  by ESLint (for example Markdown) or an affected workspace has no lint script.
- Do not reach zero by weakening rules, adding blanket disables, or excluding
  changed files. Any narrow suppression requires explicit maintainer approval
  and an explanatory comment.
- Record exact lint commands and the zero-new-findings outcome in the task
  submission, including any baseline comparison.

## Code conventions

- Use `@rcompat/*` for runtime and platform capabilities throughout Primate
  source, tests, fixtures, and scripts. This applies even to server-only code:
  `node:*` and `bun:*` imports are not allowed, including static and dynamic
  imports, re-exports, `require()`, and type-only imports. Replace existing
  native imports when changing affected code. If the portable capability does
  not exist, add and publish it in rcompat before using it here. This rule
  does not prohibit relative imports or packages used for their documented
  non-platform purposes, such as `esbuild` and `pema` in Core.
- Prefer `@rcompat/is` predicates over native type checks when an equivalent predicate exists, for example `is.array(value)` instead of `Array.isArray(value)`.
- Do not use named runtime exports. Group a module's related runtime values and
  functions in one aggregate object and export it as the module default:

  ```ts
  // document.ts
  function parse() {}
  function format() {}

  const document = { format, parse };

  export default document;

  // consumer.ts
  import document from "./document";

  document.parse();
  ```

  Import and access those members through the aggregate, for example
  `document.parse()`, rather than importing `parse` and `format` individually.
  Type-only declarations may remain named exports because TypeScript types
  cannot be properties of a runtime object.
- Treat an existing supported public named export or a framework-required named
  module binding as a compatibility boundary, not as silently compliant. Keep
  its backing implementation on a default aggregate and record the boundary in
  the audit or task. Changing or retaining the boundary requires explicit
  maintainer review; it is not precedent for new named runtime exports.
- Use a lowercase local name for a default import unless the imported value is
  instantiable. Reserve PascalCase default imports for classes, constructors,
  and framework components whose syntax or conventions require PascalCase.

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
- Use `@rcompat/*` instead of runtime-native APIs in Core, including server-only
  paths; neither `node:*` nor `bun:*` imports nor direct Deno APIs provide an
  exception. Code reachable from browser exports or client bundles must use
  browser-safe `@rcompat/*` entrypoints and must not pull in server-only modules.
- Any exception requires explicit maintainer approval and an update to this
  policy before changing Core's manifest or imports. Approval for a feature is
  not implicit approval for a new dependency.
- When adding an allowed Core dependency or a new import from one, run the
  focused Core build, tests, and lint. Refresh dependency metadata with
  `flog lock` for manifest changes. Also exercise affected
  server paths on Node, Bun, and Deno, and verify a browser/client build when
  the import can reach browser code. For build-system changes, verify a
  production application build and inspect it for unintended external runtime
  imports.

## Release branches and versions

- Use [`RELEASE.md`](RELEASE.md) when planning or creating release and
  next-development-cycle tasks. A release and its next cycle are separate
  reviewed Repopack tasks.
- `master` may track prerelease work for the next Primate line.
- Patch releases may need to target maintenance branches such as `0.40`; do not assume version bumps belong on `master`.
- For npm patch work, confirm the target branch and currently published version before changing package versions.
- For every user-facing feature or bug fix, update the current draft release
  blog post in the same task, along with the relevant documentation. Do not
  present internal-only maintenance as a user-facing change. On a maintenance
  branch, update that line's release draft rather than an unrelated draft on
  `master`. The release task must still audit the complete merged diff for
  omissions.
- When a change may require user action during upgrade, review
  `apps/website/config/updates.ts` and record actionable steps in the task and
  draft release guidance. Prepare the corresponding next-release transitions
  on `master` as part of the change; they need not wait for the release task.
  `master` is development, not the source served at `https://primate.run`.
  A future transition on `master` is not, by itself, premature stable exposure
  or a review blocker, even when `current` still names the latest shipped line.
  On the stable deployment source branch, keep `current` and transitions aligned
  with shipped releases until the actual release task. That task finalizes
  transitions against the release blog and merged code before stable deployment.

## Website deployment

- The stable Repopack website app is `web`, sourced from the stable release
  branch. Discover its configured address with `rp --json app info web`; its
  current Repopack address is `https://primate.repopack.app`, and its public URL
  is `https://primate.run`.
- The separate development app is `web-master` at
  `https://primate-master.repopack.app`; it tracks `master` and is not the
  stable release deployment target.
- Before claiming a change exposes unreleased behavior on `primate.run`, check
  the task's target branch and the stable app's configured source branch with
  `rp --json app info web`. Do not equate code merged into `master` or served by
  `web-master` with a stable deployment.
- Its Containerfile is `apps/website/Containerfile`.
- If deploying a stable release, ensure the `web` source branch contains the
  Containerfile, run `rp app deploy web`, verify its configured Repopack address,
  and verify the public `https://primate.run` release paths return HTTP 200.
