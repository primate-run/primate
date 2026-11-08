#!/bin/sh
set -eu

ROOT="$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)"
CACHE="${PRIMATE_KOTLIN_GRADLE_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/primate-kotlin-gradle}"
IMAGE="docker.io/library/gradle@sha256:d5dd38d022b3d7bca5ddd7789d5937396c27320123e5121bf06a6c06934222c0"
HELPER="$1"
PROJECT="$2"

case "$HELPER" in
  "$ROOT"/*) HELPER="/workspace/${HELPER#"$ROOT"/}" ;;
  *) echo "Kotlin Tooling helper must be inside the workspace" >&2; exit 2 ;;
esac
case "$PROJECT" in
  "$ROOT"/*) PROJECT="/workspace/${PROJECT#"$ROOT"/}" ;;
  *) echo "Kotlin Tooling project must be inside the workspace" >&2; exit 2 ;;
esac

mkdir -p "$CACHE"
if [ -n "${PRIMATE_KOTLIN_TOOLING_CIDFILE:-}" ]; then
  rm -f "$PRIMATE_KOTLIN_TOOLING_CIDFILE"
  set -- --cidfile "$PRIMATE_KOTLIN_TOOLING_CIDFILE"
else
  set --
fi
exec podman run --rm --interactive --userns=keep-id \
  "$@" \
  -v "$ROOT:/workspace:Z" \
  -v "$CACHE:/home/gradle/.gradle:Z" \
  -v /usr/lib/libatomic.so.1:/usr/lib/x86_64-linux-gnu/libatomic.so.1:ro \
  -w /workspace/backends/kotlin \
  "$IMAGE" java --class-path '/opt/gradle/lib/*' \
  "$HELPER" /workspace/backends/kotlin /opt/gradle
