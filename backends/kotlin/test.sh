#!/bin/sh
set -eu

ROOT="$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)"
ARTIFACTS="$ROOT/apps/kotlin/.primate/kotlin-build/compileSync/wasmJs/main/productionExecutable/kotlin"
TEST="$ROOT/apps/kotlin/test/runtime.js"

"$ROOT/backends/kotlin/gradle.sh" \
  :fixture:compileProductionExecutableKotlinWasmJs --warning-mode=all
MODULE=""
for candidate in "$ARTIFACTS"/*.mjs; do
  case "$candidate" in
    *.import-object.mjs|*.js-builtins.mjs) ;;
    *) MODULE="$candidate" ;;
  esac
done
if [ -z "$MODULE" ]; then
  echo "Kotlin executable module was not produced" >&2
  exit 1
fi
node "$TEST" "$MODULE"
bun "$TEST" "$MODULE"
deno run -A "$TEST" "$MODULE"
