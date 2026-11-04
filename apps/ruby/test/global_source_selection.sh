#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
TEMP_DIR="$(mktemp -d)"
REAL_RM="$(command -v rm)"
trap '"$REAL_RM" -rf "$TEMP_DIR"' EXIT

cat >"$TEMP_DIR/bundle" <<'EOF'
#!/usr/bin/env bash
printf '%s\t%s\t%s\n' "${PRIMATE_RUN_PATH-unset}" \
  "${PRIMATE_RUN_VERSION-unset}" "$*" >>"$PRIMATE_SOURCE_LOG"
EOF

cat >"$TEMP_DIR/rm" <<'EOF'
#!/usr/bin/env bash
exit 0
EOF

chmod +x "$TEMP_DIR/bundle" "$TEMP_DIR/rm"

PRIMATE_SOURCE_LOG="$TEMP_DIR/log" PATH="$TEMP_DIR:$PATH" \
  "$APP_DIR/global.sh" "= 99.0.0" >/dev/null

awk -F '\t' '
  $1 != "" || $2 != "= 99.0.0" { exit 1 }
  END { if (NR == 0) exit 1 }
' "$TEMP_DIR/log"
