#!/usr/bin/env bash
set -euo pipefail

export MR_HANDY_DATA_DIR="${MR_HANDY_DATA_DIR:-/data}"
mkdir -p "$MR_HANDY_DATA_DIR"

MODE="${MR_HANDY_MODE:-auto}"
if [ "$MODE" = "auto" ]; then
  if [ -n "${DISPLAY:-}" ]; then
    MODE="desktop"
  else
    MODE="headless"
  fi
fi

EXTRA_ARGS=(--no-sandbox --disable-dev-shm-usage)

if [ "${MR_HANDY_DISABLE_GPU:-0}" = "1" ] || [ "$MODE" = "headless" ] || [ ! -d /dev/dri ]; then
  EXTRA_ARGS+=(--disable-gpu)
fi

if [ "$MODE" = "headless" ]; then
  echo "[Mr. Handy Docker] Starting in headless Companion Bridge mode (Xvfb :99, port 17892, data: $MR_HANDY_DATA_DIR)"
  EXTRA_ARGS+=(--companion-pair)
  if [ "${MR_HANDY_TUNNEL:-0}" = "1" ]; then
    EXTRA_ARGS+=(--companion-tunnel)
  fi
  exec xvfb-run --auto-servernum --server-args="-screen 0 1280x800x24" \
    /app/node_modules/.bin/electron /app "${EXTRA_ARGS[@]}" "$@"
else
  echo "[Mr. Handy Docker] Starting in Linux Desktop GUI mode (DISPLAY=${DISPLAY:-}, data: $MR_HANDY_DATA_DIR)"
  exec /app/node_modules/.bin/electron /app "${EXTRA_ARGS[@]}" "$@"
fi
