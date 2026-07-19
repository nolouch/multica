#!/usr/bin/env bash

set -euo pipefail

TARGET="${1:-mh}"
EXPECTED_SERVER_URL="${MULTICA_SERVER_URL:-https://mul.manidudu.com}"
SSH_OPTS=(-o BatchMode=yes -o ConnectTimeout=8)

ssh "${SSH_OPTS[@]}" "$TARGET" sh -s -- "$EXPECTED_SERVER_URL" <<'REMOTE'
set -eu

expected_server_url="$1"
binary="$HOME/.local/bin/multica-custome"
launcher="$HOME/.local/bin/multica"
log_file="$HOME/.multica/daemon.log"

if [ ! -x "$binary" ]; then
  echo "Custom binary is missing or not executable: $binary" >&2
  exit 1
fi
if [ ! -L "$launcher" ] || [ "$(readlink "$launcher")" != "multica-custome" ]; then
  echo "Custom launcher is not active: $launcher" >&2
  exit 1
fi

version_line="$("$binary" --version | sed -n '1p')"
case "$version_line" in
  *-custome.*) ;;
  *)
    echo "Unexpected custom version: $version_line" >&2
    exit 1
    ;;
esac

config_output="$("$binary" config show)"
if ! printf '%s\n' "$config_output" | grep -F "server_url:   $expected_server_url" >/dev/null; then
  echo "Daemon is not configured for $expected_server_url" >&2
  printf '%s\n' "$config_output" >&2
  exit 1
fi

status_output="$("$binary" daemon status)"
if ! printf '%s\n' "$status_output" | grep -F 'running (' >/dev/null; then
  echo "Daemon is not running" >&2
  printf '%s\n' "$status_output" >&2
  exit 1
fi

if ! tail -n 200 "$log_file" | grep -F "server=$expected_server_url" >/dev/null; then
  echo "Recent daemon log does not show server=$expected_server_url" >&2
  exit 1
fi
if ! tail -n 200 "$log_file" | grep -F 'task wakeup websocket connected' >/dev/null; then
  echo "Recent daemon log does not show an active task wakeup websocket" >&2
  exit 1
fi

echo "$version_line"
printf '%s\n' "$status_output"
echo "server_url: $expected_server_url"
echo "custom launcher: $launcher -> $(readlink "$launcher")"
echo "task wakeup websocket: connected"
REMOTE
