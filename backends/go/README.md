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

The module follows semantic versions in the form `vX.Y.Z`. Repopack release
jobs publish an immutable module archive from an exact Primate source revision;
the corresponding `.info`, `.mod`, and `.zip` artifacts are served through the
`primate.run/go` module proxy. Release infrastructure is tracked separately
from source ownership so importing the backend does not imply that an
unpublished version is available remotely.
