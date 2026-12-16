#!/bin/bash
# PackageForge smoke journey by A.R.J: launches the real app headlessly,
# walks every view against real system package data, exercises the
# confirmation flow up to Cancel (never executes a change), and reports
# timings, overflow, and memory. Usage: tools/smoke.sh [WIDTHxHEIGHT] [app-path]
set -u
cd "$(dirname "$0")/.."
SIZE="${1:-1180x800}"
APP="${2:-.}"
echo "smoke size=$SIZE app=$APP"
PACKAGEFORGE_SMOKE=1 PACKAGEFORGE_SMOKE_SIZE="$SIZE" \
  timeout 180 xvfb-run -a npx electron --no-sandbox "$APP" 2>/dev/null \
  | grep -E 'PACKAGEFORGE_SMOKE' || echo "SMOKE FAILED (no result line)"
