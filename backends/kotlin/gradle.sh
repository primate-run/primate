#!/bin/sh
set -eu

ROOT="$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)"
CACHE="${PRIMATE_KOTLIN_GRADLE_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/primate-kotlin-gradle}"
IMAGE="docker.io/library/gradle@sha256:d5dd38d022b3d7bca5ddd7789d5937396c27320123e5121bf06a6c06934222c0"
HOST_UID="$(id -u)"
HOST_GID="$(id -g)"
CONTAINER_HOME="/primate-home"

cache_error() {
  echo "Kotlin Gradle cache is not writable: $1" >&2
  echo "See backends/kotlin/README.md for narrow ownership recovery." >&2
  exit 2
}

mkdir -p "$CACHE" || cache_error "$CACHE"
for directory in "$CACHE" "$CACHE"/*; do
  if [ -d "$directory" ] && { [ ! -w "$directory" ] || [ ! -x "$directory" ]; }; then
    cache_error "$directory"
  fi
done
if [ -n "${PRIMATE_MAVEN_USERNAME:-}" ]; then
  exec podman run --rm --userns=keep-id --user "$HOST_UID:$HOST_GID" \
    -e HOME="$CONTAINER_HOME" \
    -e GRADLE_USER_HOME="$CONTAINER_HOME" \
    -e JAVA_TOOL_OPTIONS="-Duser.home=$CONTAINER_HOME" \
    -e PRIMATE_RELEASE_REVISION \
    -e PRIMATE_MAVEN_USERNAME \
    -e PRIMATE_MAVEN_TOKEN \
    -e PRIMATE_MAVEN_SIGNING_KEY \
    -e PRIMATE_MAVEN_SIGNING_PASSWORD \
    -v "$ROOT:/workspace:Z" \
    -v "$CACHE:$CONTAINER_HOME:Z" \
    -v /usr/lib/libatomic.so.1:/usr/lib/x86_64-linux-gnu/libatomic.so.1:ro \
    -w /workspace/backends/kotlin \
    "$IMAGE" gradle --no-daemon "$@"
fi
if [ -n "${PRIMATE_RELEASE_REVISION:-}" ]; then
  exec podman run --rm --userns=keep-id --user "$HOST_UID:$HOST_GID" \
    -e HOME="$CONTAINER_HOME" \
    -e GRADLE_USER_HOME="$CONTAINER_HOME" \
    -e JAVA_TOOL_OPTIONS="-Duser.home=$CONTAINER_HOME" \
    -e PRIMATE_RELEASE_REVISION \
    -v "$ROOT:/workspace:Z" \
    -v "$CACHE:$CONTAINER_HOME:Z" \
    -v /usr/lib/libatomic.so.1:/usr/lib/x86_64-linux-gnu/libatomic.so.1:ro \
    -w /workspace/backends/kotlin \
    "$IMAGE" gradle --no-daemon "$@"
fi
exec podman run --rm --userns=keep-id --user "$HOST_UID:$HOST_GID" \
  -e HOME="$CONTAINER_HOME" \
  -e GRADLE_USER_HOME="$CONTAINER_HOME" \
  -e JAVA_TOOL_OPTIONS="-Duser.home=$CONTAINER_HOME" \
  -v "$ROOT:/workspace:Z" \
  -v "$CACHE:$CONTAINER_HOME:Z" \
  -v /usr/lib/libatomic.so.1:/usr/lib/x86_64-linux-gnu/libatomic.so.1:ro \
  -w /workspace/backends/kotlin \
  "$IMAGE" gradle --no-daemon "$@"
