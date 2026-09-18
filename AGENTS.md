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

- This is a pnpm workspace.
- Common root commands:
  - `pnpm -r build`
  - `pnpm -r test`
  - `pnpm --filter @primate/core test`
  - `pnpm --filter @primate/core build`
- Prefer focused package tests/builds for the files you changed, then mention exact verification commands in the task submission.
- Use `pnpm install --lockfile-only` when a package manifest change may require lockfile updates.

## Code conventions

- Prefer `@rcompat/is` predicates over native type checks when an equivalent predicate exists, for example `is.array(value)` instead of `Array.isArray(value)`.

## Release branches and versions

- `master` may track prerelease work for the next Primate line.
- Patch releases may need to target maintenance branches such as `0.40`; do not assume version bumps belong on `master`.
- For npm patch work, confirm the target branch and currently published version before changing package versions.

## Website deployment

- The Repopack website app is `web`.
- Its Containerfile is `apps/website/Containerfile`.
- The public app URL is `https://primate-web.repopack.app`.
- If deploying, ensure the app source branch contains the Containerfile, run `rp app deploy web`, and verify the public URL returns HTTP 200.
