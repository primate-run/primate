#!/bin/sh
set -eu

ROOT="$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)"
CACHE="${PRIMATE_KOTLIN_GRADLE_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/primate-kotlin-gradle}"
IMAGE="docker.io/library/gradle@sha256:d5dd38d022b3d7bca5ddd7789d5937396c27320123e5121bf06a6c06934222c0"

mkdir -p "$CACHE"
if [ -n "${PRIMATE_MAVEN_USERNAME:-}" ]; then
  exec podman run --rm --userns=keep-id \
    -e PRIMATE_RELEASE_REVISION \
    -e PRIMATE_MAVEN_USERNAME \
    -e PRIMATE_MAVEN_TOKEN \
    -e PRIMATE_MAVEN_SIGNING_KEY \
    -e PRIMATE_MAVEN_SIGNING_PASSWORD \
    -v "$ROOT:/workspace:Z" \
    -v "$CACHE:/home/gradle/.gradle:Z" \
    -w /workspace/backends/kotlin \
    "$IMAGE" gradle --no-daemon "$@"
fi
if [ -n "${PRIMATE_RELEASE_REVISION:-}" ]; then
  exec podman run --rm --userns=keep-id \
    -e PRIMATE_RELEASE_REVISION \
    -v "$ROOT:/workspace:Z" \
    -v "$CACHE:/home/gradle/.gradle:Z" \
    -w /workspace/backends/kotlin \
    "$IMAGE" gradle --no-daemon "$@"
fi
exec podman run --rm --userns=keep-id \
  -v "$ROOT:/workspace:Z" \
  -v "$CACHE:/home/gradle/.gradle:Z" \
  -w /workspace/backends/kotlin \
  "$IMAGE" gradle --no-daemon "$@"
