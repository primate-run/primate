# primate.run/go

Primate Go integration.

## Packages
- `primate.run/go/core`
  Shared types (`Request`, `Body`, `Kind`) + JS/WASM bridge methods.

- `primate.run/go/route`
  Route verbs: `route.Post`, `route.Get`

## Usage
```go
package main

import "primate.run/go/route"

var _ = route.Post(func(request route.Request) any {
  s, _ := request.Body.Text()
  return s
})
```

## Development

This module is maintained in `backends/go` of the Primate monorepo. Run its
focused checks from this directory:

```bash
GOOS=js GOARCH=wasm go build ./...
GOOS=js GOARCH=wasm go test ./...
test -z "$(gofmt -l .)"
```

The `apps/go` fixture uses a local `replace` directive so monorepo builds test
the in-tree source rather than a separately published copy.

## Releases

The module follows semantic versions in the form `vX.Y.Z`. Publication creates
the canonical Repopack tag `releases/primate-go/vX.Y.Z` on the exact monorepo
source revision, avoiding collisions with Primate framework tags. Never move or
reuse a release tag or version.

The reviewed [`repopack-job.json`](repopack-job.json) configuration defines the
Repopack `go-module-release` job. The `primate-go` product and its public
`stable` channel own published versions. The job builds the standard `.info`,
`.mod`, and `.zip` proxy artifacts from an exact Primate revision and validates
them through a clean external consumer before publication. Repopack retains the
immutable job, source revision, artifact digests, and release actor as
provenance.

To prepare a release:

1. Update and verify the module in `backends/go` on a reviewed release commit.
2. Run `go-module-release` from that exact full commit SHA with `VERSION=vX.Y.Z`
   and `RELEASE_TIME` set to the commit's UTC RFC 3339 timestamp. Set `VERSIONS`
   to the whitespace-separated, ascending list of every stable channel version,
   including the new version. Repopack records all three effective inputs.
3. Inspect the job log and artifacts. Dry-run publication to product
   `primate-go`, then publish and promote the version to `stable`. On the first
   release, designate `stable` as the product's default channel.
4. Verify that the public stable-channel discovery resolves `@latest`, the full
   version list, and immutable version artifacts. Then test a clean consumer
   with the default Go environment and an empty module cache. The
   `/go?go-get=1` vanity metadata must resolve the module through the
   `primate.run` proxy without GitHub.

The proxy serves historical versions with immutable caching. Its `list` and
`@latest` metadata are refreshed only when a reviewed release is promoted. A
published version is never rebuilt or replaced; corrections use a new semantic
version. Do not publish a version before the matching `primate.run` proxy routes
are deployed; the first in-tree release follows the Primate 0.45 deployment.
