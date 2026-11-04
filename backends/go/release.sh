#!/bin/sh
set -eu

MODULE="primate.run/go"
ROOT="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
VERSION="${1:-}"
RELEASE_TIME="${2:-}"
OUTPUT="${3:-$ROOT/dist}"
SOURCE_SHA="${4:-}"
VERSIONS="${5:-}"

if ! printf '%s\n' "$VERSION" \
  | grep -Eq '^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$'; then
  echo "usage: $0 vX.Y.Z time output source-sha 'vX.Y.Z ...'" >&2
  exit 1
fi

case "$RELEASE_TIME" in
  ????-??-??T??:??:??Z) ;;
  *)
    echo "release time must be UTC RFC 3339 (YYYY-MM-DDTHH:MM:SSZ)" >&2
    exit 1
    ;;
esac

if ! printf '%s\n' "$SOURCE_SHA" | grep -Eq '^[0-9a-f]{40}$'; then
  echo "source SHA must be a full 40-character Git commit" >&2
  exit 1
fi

NORMALIZED=""
for candidate in $VERSIONS; do
  if ! printf '%s\n' "$candidate" \
    | grep -Eq '^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$'; then
    echo "versions must contain only stable semantic versions" >&2
    exit 1
  fi
  NORMALIZED="${NORMALIZED}${NORMALIZED:+
}${candidate}"
done
SORTED="$(printf '%s\n' "$NORMALIZED" | sort -V -u)"
if test "$NORMALIZED" != "$SORTED"; then
  echo "versions must be unique and sorted in ascending order" >&2
  exit 1
fi
if test "$(printf '%s\n' "$NORMALIZED" | tail -n 1)" != "$VERSION"; then
  echo "versions must end with $VERSION" >&2
  exit 1
fi

PROXY="$OUTPUT/$MODULE/@v"
STAGING="$(mktemp -d)"
PREFIX="$MODULE@$VERSION"
trap 'rm -rf "$STAGING"' EXIT

rm -rf "$OUTPUT"
mkdir -p "$PROXY" "$STAGING/$PREFIX"

for file in LICENSE README.md go.mod; do
  cp "$ROOT/$file" "$STAGING/$PREFIX/$file"
done

for directory in core i18n pema response route session types; do
  mkdir -p "$STAGING/$PREFIX/$directory"
  find "$ROOT/$directory" -type f -name '*.go' -exec \
    cp {} "$STAGING/$PREFIX/$directory"/ \;
done

find "$STAGING/$PREFIX" -type f -exec touch -t 198001010000 {} +
(
  cd "$STAGING"
  find "$PREFIX" -type f | LC_ALL=C sort | zip -X -q "$PROXY/$VERSION.zip" -@
)

cp "$ROOT/go.mod" "$PROXY/$VERSION.mod"
printf '{"Version":"%s","Time":"%s"}\n' \
  "$VERSION" "$RELEASE_TIME" > "$PROXY/$VERSION.info"
for candidate in $VERSIONS; do printf '%s\n' "$candidate"; done > "$PROXY/list"
cp "$PROXY/$VERSION.info" "$OUTPUT/$MODULE/@latest"
printf '{"module":"%s","version":"%s","time":"%s","source":"%s"}\n' \
  "$MODULE" "$VERSION" "$RELEASE_TIME" "$SOURCE_SHA" \
  > "$OUTPUT/provenance.json"

GOOS=js GOARCH=wasm go -C "$ROOT" build ./...
test -z "$(gofmt -l "$ROOT")"

CONSUMER="$STAGING/consumer"
mkdir -p "$CONSUMER"
cat > "$CONSUMER/go.mod" <<EOF
module example.test/primate-go-consumer

go 1.26

require $MODULE $VERSION
EOF
cat > "$CONSUMER/main.go" <<'EOF'
package main

import "primate.run/go/route"

var _ = route.Get

func main() {}
EOF

GOPROXY="file://$OUTPUT" GOSUMDB=off \
  GOMODCACHE="$STAGING/cache" go -C "$CONSUMER" get "$MODULE@$VERSION"
GOPROXY="file://$OUTPUT" GOSUMDB=off GOOS=js GOARCH=wasm \
  GOMODCACHE="$STAGING/cache" go -C "$CONSUMER" build .
GOPROXY="file://$OUTPUT" GOSUMDB=off GOOS=js GOARCH=wasm \
  GOMODCACHE="$STAGING/cache" go -C "$CONSUMER" test .

test -f "$STAGING/cache/cache/download/$MODULE/@v/$VERSION.ziphash"
