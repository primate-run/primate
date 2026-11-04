#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$APP_DIR"

GEM_REPO="${1:-../../backends/ruby}"
if [[ ! -f "${GEM_REPO}/primate-run.gemspec" ]]; then
  echo "!! ${GEM_REPO} does not contain primate-run.gemspec"
  exit 1
fi

echo ">> Building gem from: $GEM_REPO"
pushd "$GEM_REPO" >/dev/null
gem build primate-run.gemspec
GEM_FILE="$(ls -t primate-run-*.gem | head -n1)"
VERSION="$(echo "$GEM_FILE" | sed -n 's/^primate-run-\(.*\)\.gem$/\1/p')"
popd >/dev/null
echo ">> Using version: $VERSION"

rm -f vendor/cache/primate-run-*.gem
rm -rf vendor/bundle

bundle config set --local path "vendor/bundle"
PRIMATE_RUN_PATH="$GEM_REPO" bundle install

mkdir -p vendor/cache
cp -f "${GEM_REPO}/${GEM_FILE}" vendor/cache/

RUBY_API_VERSION="$(ruby -rrbconfig -e 'print RbConfig::CONFIG["ruby_version"]')"
GEM_HOME="vendor/bundle/ruby/${RUBY_API_VERSION}"
gem install --local --install-dir "$GEM_HOME" --no-document \
  "vendor/cache/${GEM_FILE}"

ruby -I "${GEM_HOME}/gems/primate-run-${VERSION}/lib" \
  -e 'require "primate"; puts "primate-run version -> #{Primate::VERSION} (from monorepo cache)"'

echo ">> Done."
