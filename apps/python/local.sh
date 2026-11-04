#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$APP_DIR"

PACKAGE_PATH="${1:-../../backends/python}"
if [[ ! -f "$PACKAGE_PATH/pyproject.toml" ]]; then
  echo "!! $PACKAGE_PATH does not contain pyproject.toml"
  exit 1
fi

WHEEL_DIR="$APP_DIR/.primate/python"
uv build --wheel --clear --no-create-gitignore --out-dir "$WHEEL_DIR" \
  "$PACKAGE_PATH"
WHEEL="$(find "$WHEEL_DIR" -maxdepth 1 -name '*.whl' -print -quit)"
if [[ -z "$WHEEL" ]]; then
  echo "!! failed to build a wheel from $PACKAGE_PATH"
  exit 1
fi

uv venv --clear
uv pip install --refresh --link-mode=copy "$WHEEL"
uv pip show primate-run | grep Version
