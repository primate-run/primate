# Release workflow

This is the operational checklist for Primate releases. A release and the next
development cycle are **two separate Repopack tasks**. Use the reviewed Flog
0.1.x version allowed by `package.json`, record its exact patch version, and
stop on unexplained output rather than bypassing a safeguard.

This document does not authorize npm publication, Git ref creation, or website
deployment. Those release operations require explicit operator authorization.

## 1. Release task

Create this task from the branch that will receive the release. Use `master` for
the next main-line release and the applicable maintenance branch for a patch:

```bash
rp task create --title "Release Primate X.Y.Z" --file /path/to/task.md --take
# Maintenance example:
rp task create --base 0.YY --title "Release Primate X.Y.Z" \
  --file /path/to/task.md --take
```

The task description should name the target release, previous release, target
branch, expected public packages, website source, and the point at which the
operator must authorize publication and deployment.

### Establish the release inventory

- [ ] Run `rp bootstrap`, confirm a clean task branch and its target, and record
      the candidate base SHA.
- [ ] Confirm the last shipped release, maintenance branch/tag convention, and
      registry state. Check the relevant Git history/tags and published npm
      versions (for example `npm view <package> version --json`); do not infer
      publication from manifests alone.
- [ ] Run `flog --version` and `flog bump --help`. The current `flog bump`
      interface has no positional version argument. Maintainers deliberately
      choose seed versions; bump compares them with registry baselines and
      proposes minimum transitive version/range obligations. It does not infer
      semantic intent. Confirm the current contract in Flog's
      `docs/commands/bump.md` and `docs/release-sets.md`.
- [ ] Capture `flog bump --dry-run --json` and review every public package's
      baseline, current and proposed version, dependency range changes, release
      ordering, and all reported issues.
- [ ] Audit merged commits and the complete diff from the previous release to
      the candidate. Task labels and open-task lists are not a release changelog.
      Classify user-facing features/fixes, upgrade effects and internal-only work.

### Finish release content and dependencies

- [ ] Finalize `apps/website/views/docs/blog/primate-0XY.md`. Cross-check every
      public feature and bug fix against the merged diff; omit or clearly label
      internal-only maintenance. Verify examples, links and migration guidance
      against the code and current documentation. Set the post's `epoch` to the
      actual release date (draft posts may use the current date to sort first).
      Replace all three skeleton placeholders with verified highlights; keep
      their headings in the same order as the three highlights in the title and
      retain the quickstart callout.
      Use the project's branch/task preview and review the actual rendered
      draft, not only its source.
- [ ] Update affected documentation alongside the post.
- [ ] Review `apps/website/config/updates.ts` against the blog and code. A
      transition maps one shipped release line to its next line and contains
      only actionable user todos. Add required transitions in sequence; if no
      manual action is needed, use an empty todo list rather than inventing a
      step. Set `current` to the new line only in the actual release candidate,
      while preserving still-supported transitions and the stable endpoint.
- [ ] Plan compatible dependency updates with
      `flog upgrade -r --dry-run --json`; apply reviewed minor/patch updates and
      reconcile `flog.lock` with `flog upgrade -r --yes --json`.
- [ ] Explicitly inspect majors with
      `flog upgrade -r --latest --dry-run --json`. Test and adopt suitable
      upgrades by naming the reviewed dependencies in a subsequent dry run and
      confirmed application, or record why each relevant major is deferred. Do
      not silently introduce majors immediately before publication.

### Stage and verify versions

- [ ] Establish the intended version independently for every versioned
      workspace. Do not make every package equal to `primate`; packages have
      independent histories. Include only packages that should publish, keep
      private packages private, and review all `workspace:` ranges.
- [ ] Deliberately stage the reviewed seed versions, then rerun
      `flog bump --dry-run --json`. Existing higher author-chosen versions are
      preserved; bump supplies only minimum transitive package/range repairs.
      Proceed with `flog bump --yes --json` only when that exact registry-backed
      plan is correct. It atomically synchronizes affected manifests and
      `flog.lock`, but does not install, build, pack or publish. Review its
      output and do not use undocumented bump syntax.
- [ ] Run `flog lock`, `flog install`, and an idempotent lock check. Verify each
      manifest version/range against its workspace record in `flog.lock`.
- [ ] Run focused builds/tests/lint first, then the applicable package and app
      suites. A release candidate introduces zero new lint findings.
- [ ] Build the production website and at least one representative production
      application. Inspect publish/build artifacts for expected files, versions,
      source maps/externals and absence of private or source-only files.
- [ ] Run `flog run smoke:development`. This packs the candidate `primate`,
      `@primate/core`, and `pema`, then creates separate lockfile-free consumers
      under Node and Bun. Each fresh install resolves the declared external
      dependency ranges, records the runtime and resolved `@rcompat/fs` version,
      starts `primate dev`, and requests the server-rendered route, emitted CSS
      and JavaScript, and a static asset. This is the release gate for both
      maintenance and main-line candidates, including the 0.44 no-lockfile
      regression and future runtime/dependency updates. Keep the focused Core
      development-mode test as the faster package-test signal.
- [ ] Run a clean publish preflight, normally:

      ```bash
      flog publish -r --tag latest --access public --dry-run --json
      ```

      It must select exactly the intended public release set with no overrides
      or incomplete-release-set exceptions.
- [ ] Submit the task with `rp task submit --push --file ...`. Do not merge
      locally or commit directly to the target/release branch.

### Publish and deploy only after approval

After review and server-side merge, use a clean checkout of the exact merged
SHA and repeat the version, lock, test/build, artifact and publish preflights.
Then pause for explicit operator authorization.

- [ ] Publish the reviewed set with Flog (normally
      `flog publish -r --tag latest --access public --yes --json`). Complete npm
      2FA through the approved operator flow; never record an OTP or token in a
      task, shell history or repository.
- [ ] Verify every intended package/version and dist-tag from the registry, and
      verify private packages were not published.
- [ ] If the release plan requires a maintenance branch or release tag, create
      it at the exact merged release SHA using the repository's established
      naming convention (for example branch `0.XY` and tag `X.Y.Z`), push only
      to the canonical Repopack remote, and verify the remote refs. A ref does
      not replace the reviewed task and must not contain extra commits.
- [ ] Point the `web` app at the reviewed release source (for example
      `rp app update web --source 0.XY`), run `rp app deploy web`, and verify
      the configured stable-app address reported by `rp --json app info web`.
      Then verify the actual public stable site at `https://primate.run/`, the
      release post at `/blog/primate-0XY`, `/blog.rss`, and
      `/update?from=<line>`. Confirm the current line returns no next transition
      and supported older lines return the intended ordered todos. The separate
      `web-master` app (`https://primate-master.repopack.app`) tracks `master`
      for development; do not deploy it or use it as stable-release evidence.
- [ ] Record merged/source/deployed SHAs, registry results, refs, checks and any
      known external test limitations in the release task.

## 2. Next-development-cycle task

Create this only after the release is complete, as a separate task from the
newly released `master` (or the explicitly chosen target branch):

```bash
rp task create --title "Start the Primate X.(Y+1) development cycle" \
  --file /path/to/task.md --take
```

- [ ] Confirm the base is the merged release SHA and registry versions match the
      release. Do not modify the stable maintenance branch/tag.
- [ ] Advance `primate` to the next minor `.0-pre`. Advance every other
      versioned workspace from its own released version to its own next minor
      `.0-pre`, including private versioned packages; do not copy Primate's
      number across packages.
- [ ] Review `flog bump --help` and a registry-backed
      `flog bump --dry-run --json` after staging the deliberate next-cycle seed
      versions. Apply the exact reviewed transitive repairs with
      `flog bump --yes --json`, run `flog lock`, and verify all manifest,
      `workspace:` range and lockfile records. Do not publish anything.
- [ ] Create a draft blog file for the next release with an `epoch` set to the
      current date so it sorts first and the usual author metadata. Use the title
      `Primate VERSION: XXX, YYY and ZZZ` and this body skeleton, replacing
      `VERSION` with the next version number but leaving the three highlights
      as placeholders until user-facing work is merged:

      ```md
      !!!
      If you're new to Primate, we recommend reading the [quickstart] page to get
      started.
      !!!

      ## XXX

      ## YYY

      ## ZZZ

      [quickstart]: /docs/quickstart
      ```

      Keep the three headings aligned with the title as features land. The
      placeholders are not release claims; replace them with verified highlights
      before publication.
- [ ] Leave `apps/website/config/updates.ts` pointing to the latest **shipped**
      line. Do not add a speculative transition or advance `current` merely
      because workspace manifests now use `-pre` versions.
- [ ] Run focused builds and lint, the package build graph, and other checks
      appropriate to version/range changes. Submit through Repopack and record
      the exact Flog version and commands.
- [ ] Do not publish, tag, modify the release branch, deploy the website, or
      publish the placeholder draft in this task.

These templates document the process only; task #297 does not execute a
release or start another development cycle.
