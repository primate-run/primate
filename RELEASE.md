# Release workflow

A release and its next development cycle are **separate reviewed Repopack tasks**.
Use a reviewed Flog 0.1.x release compatible with `package.json` and record its
exact patch version. Stop on unexplained failures; this checklist authorizes no
publication, Git refs, or deployment. Those require explicit operator approval.

## 1. Prepare the release task

Create the task against the release target (`master` for the main line, or the
maintenance branch for a patch), and name the previous release, target branch,
public package/SDK candidates, website source, and authorization checkpoint.
Use `rp task create --title "Release Primate X.Y.Z" --file /path/to/task.md
--take` (add `--base 0.YY` for a maintenance release). Work only on the task
branch; submit for review, never merge locally.

### Inventory and plan

- [ ] Run `rp bootstrap`; record the canonical remote, clean task branch, target
      and base SHA. Verify the last shipped release, tags and **registry** versions
      independently of local manifests. Audit the complete merged diff since that
      release for user-facing changes, upgrade actions and internal work.
- [ ] Review `flog bump --help`, Flog's `docs/commands/bump.md` and
      `docs/release-sets.md`, then capture `flog bump --dry-run --json`. Bump has
      no positional version argument and does not choose semantic versions:
      maintainers seed versions; bump proposes minimum transitive repairs.
- [ ] Decide each versioned workspace's intended version and public release set
      separately; do not copy `primate`'s version to other packages or publish
      private packages. Review registry baselines, `workspace:` ranges, ordering
      and every bump issue.
- [ ] Audit **each backend SDK against its own last published API/version**,
      including unpublished changes already in Primate. Record which need a new
      compatibility line or first publication, and why unchanged SDKs do not.
      For affected SDKs, verify ecosystem versions, tags, package paths,
      artifacts, Core's `packages/core/src/private/server/TAG.ts`, adapter gates,
      app fixtures and applicable npm adapter versions. Stage and test SDK
      versions and integrations (for 0.45, coordinate with #347); this does not
      authorize publication. Plan publication order around each SDK's actual
      distribution prerequisites.

### Prepare content and verify the candidate

- [ ] Finalize the release post against the merged diff, documentation and
      rendered preview. Verify examples, links, actual release date, quickstart
      callout, Unix-seconds `epoch` frontmatter and three title highlights in
      the same order as their headings.
      Update affected guides and package-owned changelogs. In
      `apps/website/config/updates.ts`, preserve supported transitions, include
      only actionable upgrade steps (or an empty list), and advance `current`
      only in the actual release candidate.
- [ ] Review compatible dependency updates with
      `flog upgrade -r --dry-run --json`, apply approved updates with
      `flog upgrade -r --yes --json`. Separately inspect range-crossing updates
      with `flog upgrade -r --latest` in a real terminal. It displays the plan
      before asking to apply it: answer **N** for review only, and stop on any
      reported dependency conflicts. Flog 0.1.15 does not allow `--latest` with
      `--dry-run`, `--json`, or `--yes`. After review, select approved dependencies
      with `flog upgrade -r --latest <dependency ...>` and confirm only their
      intended changes. Test adopted majors or record why they are deferred;
      keep `flog.lock` in sync.
- [ ] Seed deliberate package versions; review the registry-backed
      `flog bump --dry-run --json`, then apply the exact plan with
      `flog bump --yes --json`. Check its output, run `flog lock` and
      `flog install`, verify manifest/range/lock consistency and an idempotent
      lock check. Bump does not install, build or publish.
- [ ] Run focused then applicable package/app builds and tests, plus lint with
      **zero new findings**. Build the production website and a representative
      production app; inspect built and publishable artifacts for correct files,
      versions, source maps/externals and no private or source-only files.
- [ ] Run `flog run smoke:development`: it packs the candidate `primate`,
      `@primate/core` and `pema`, installs fresh lockfile-free Node and Bun
      consumers, and tests `primate dev`, server rendering, CSS, JS and assets.
      Record resolved external dependencies. This gate applies to maintenance
      releases too.
- [ ] Run a clean `flog publish -r --tag latest --access public --dry-run
      --json`. It must select exactly the intended public set, without overrides
      or incomplete-release exceptions. Save the successful plan and run
      `flog run check:changelogs -- /path/to/publish-plan.json`. Check exact
      versions, dates and truthful entries for selected packages with their own
      changelogs; explicitly justify any `--metadata-only=package:reason`.
      Run the website changelog test/build and inspect `/api/changelog` when
      that changelog changes.
- [ ] Record exact Flog version, checks, artifact and SDK publication plans;
      submit via `rp task submit --push --file /path/to/summary.md` for review.

### After review: stop for authorization, then publish in order

After the task merges server-side, recheck the **exact merged SHA** in a clean
checkout: versions, lock, builds/tests, artifacts, SDK preflights, npm dry run
and changelog check. Stop for explicit operator approval of the exact SDK
artifacts/ecosystems, npm packages/versions/dist-tags, refs and stable website
deployment. A reviewed task or passing dry run is not publication approval.

1. Publish approved SDKs whose distribution endpoints are live **before npm**
   (for 0.45, Python and Ruby if required). Verify versions, paths and metadata.
   If no SDK release is needed, record why. SDK publication is separate from
   Flog/npm. Do not publish the first `primate.run/go` module yet: its public
   proxy routes require the 0.45 website deployment.
2. After the required pre-npm SDKs are available, publish the approved npm set
   (normally `flog publish -r --tag latest --access public --yes --json`).
   Complete 2FA through the operator flow; never record secrets. Verify each
   intended registry version/dist-tag and that private packages stayed private.
3. Create any approved maintenance ref/tag at the exact merged release SHA and
   push **only** to the canonical Repopack remote; verify the remote refs. A ref
   does not replace review and must contain no extra commits.
4. Deploy the approved stable source via Repopack app `web`, **not** `web-master`:
   inspect `rp --json app info web`, set its source if needed, deploy and verify
   both its configured address and `https://primate.run/`, the release post,
   `/blog.rss` and `/update?from=<line>` (including older supported transitions).
   For a Go module release, also verify the public `/go?go-get=1` discovery and
   `/primate.run/go/@v/list` proxy route are live before publishing it.
5. If an approved Go release is planned, publish it **after** the stable proxy
   routes work, promote the reviewed version to the stable channel, and verify
   `@latest`, the version list, immutable artifacts and a clean Go consumer.
   Record merged/source/deployed SHAs, registry results and test limitations;
   do not mark the release complete while a planned SDK publication is pending.

## 2. Start the next development cycle

Only **after** the release completes, create a separate reviewed task from its
merged target branch with `rp task create --title "Start the Primate X.(Y+1)
development cycle" --file /path/to/task.md --take`.

- [ ] Confirm merged SHA and registry versions; leave stable refs untouched.
      Advance `primate` and each other versioned workspace from **its own**
      released version to its next minor `.0-pre`, including private workspaces.
      Review `flog bump --help` and the registry-backed dry run; apply only the
      reviewed transitive repairs with `flog bump --yes --json`, run `flog lock`
      and verify all manifests, ranges and lock records. Do not publish.
- [ ] Create the next release blog draft with author metadata and today's Unix
      seconds `epoch` (to sort first), title `Primate VERSION: XXX, YYY and ZZZ`,
      the quickstart callout, and three matching placeholder headings. These
      are **not** release claims; replace them with verified highlights as work
      merges.
- [ ] Leave `apps/website/config/updates.ts` on the latest **shipped** line;
      neither add a speculative transition nor advance `current` for `-pre`.
      Run focused builds/lint and the package build graph, submit for review,
      and record Flog version and checks. Do not publish, tag, deploy, modify a
      release branch or publish the placeholder draft.
