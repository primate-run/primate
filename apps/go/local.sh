#!/usr/bin/env bash
set -euo pipefail

LOCAL_PATH="${1:-../../backends/go}"

if [ ! -d "$LOCAL_PATH" ]; then
  echo "Error: Directory $LOCAL_PATH does not exist"
  exit 1
fi

if grep -q "replace primate.run/go" go.mod; then
  sed -i.bak "s|replace primate.run/go =>.*|replace primate.run/go => $LOCAL_PATH|" go.mod
  rm go.mod.bak
else
  echo "" >> go.mod
  echo "replace primate.run/go => $LOCAL_PATH" >> go.mod
fi

go mod tidy
echo "✓ Using local primate.run/go from $LOCAL_PATH"
