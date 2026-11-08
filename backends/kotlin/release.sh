#!/bin/sh
set -eu

if [ "${PRIMATE_RELEASE_AUTHORIZED:-}" != "yes" ]; then
  echo "Set PRIMATE_RELEASE_AUTHORIZED=yes after release approval" >&2
  exit 1
fi

for name in \
  PRIMATE_KOTLIN_VERSION \
  PRIMATE_RELEASE_REVISION \
  PRIMATE_MAVEN_USERNAME \
  PRIMATE_MAVEN_TOKEN \
  PRIMATE_MAVEN_SIGNING_KEY \
  PRIMATE_MAVEN_SIGNING_PASSWORD
do
  eval "value=\${$name:-}"
  if [ -z "$value" ]; then
    echo "Missing release credential: $name" >&2
    exit 1
  fi
done

ROOT="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
BASE="https://ossrh-staging-api.central.sonatype.com"
NAMESPACE="run.primate"

"$ROOT/gradle.sh" \
  :kotlin:publishAllPublicationsToReleaseRepository \
  "-PprimateKotlinVersion=$PRIMATE_KOTLIN_VERSION" \
  --warning-mode=all

AUTH="$(printf '%s:%s' "$PRIMATE_MAVEN_USERNAME" "$PRIMATE_MAVEN_TOKEN" \
  | base64 | tr -d '\n')"
curl --fail-with-body --silent --show-error \
  --request POST \
  --header "Authorization: Bearer $AUTH" \
  "$BASE/manual/upload/defaultRepository/$NAMESPACE?publishing_type=user_managed"

echo "Transferred staging repository to the Central Portal for validation."
echo "Inspect and manually release or drop it in the Publisher Portal."
