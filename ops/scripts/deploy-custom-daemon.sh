#!/usr/bin/env bash

set -euo pipefail

TARGET="${1:-mh}"
SERVER_URL="${MULTICA_SERVER_URL:-https://mul.manidudu.com}"
APP_URL="${MULTICA_APP_URL:-$SERVER_URL}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

for command_name in go git ssh scp shasum; do
  if ! command -v "$command_name" >/dev/null 2>&1; then
    echo "Missing required command: $command_name" >&2
    exit 1
  fi
done

SSH_OPTS=(-o BatchMode=yes -o ConnectTimeout=8)

remote_os="$(ssh "${SSH_OPTS[@]}" "$TARGET" 'uname -s' | tr '[:upper:]' '[:lower:]')"
remote_arch="$(ssh "${SSH_OPTS[@]}" "$TARGET" 'uname -m')"

case "$remote_os" in
  darwin) goos="darwin" ;;
  linux) goos="linux" ;;
  *)
    echo "Unsupported remote OS: $remote_os" >&2
    exit 1
    ;;
esac

case "$remote_arch" in
  arm64 | aarch64) goarch="arm64" ;;
  x86_64 | amd64) goarch="amd64" ;;
  *)
    echo "Unsupported remote architecture: $remote_arch" >&2
    exit 1
    ;;
esac

official_version="$(
  ssh "${SSH_OPTS[@]}" "$TARGET" \
    '/opt/homebrew/bin/multica --version 2>/dev/null | sed -n "1s/^multica //; 1s/ .*//; 1p"' || true
)"
if [[ -z "$official_version" ]]; then
  official_version="$(git -C "$REPO_ROOT" describe --tags --match 'v[0-9]*' --abbrev=0 2>/dev/null | sed 's/^v//' || true)"
fi
official_version="${official_version:-0.0.0}"

commit="$(git -C "$REPO_ROOT" rev-parse --short=12 HEAD 2>/dev/null || echo unknown)"
timestamp="$(date -u '+%Y%m%d%H%M%S')"
build_date="$(date -u '+%Y-%m-%dT%H:%M:%SZ')"
dirty_suffix=""
if [[ -n "$(git -C "$REPO_ROOT" status --porcelain -- server)" ]]; then
  dirty_suffix=".dirty"
fi
version="${CUSTOM_VERSION:-${official_version}-custome.${timestamp}.${commit}${dirty_suffix}}"

build_dir="$(mktemp -d "${TMPDIR:-/tmp}/multica-custome-build.XXXXXX")"
trap 'rm -rf "$build_dir"' EXIT
binary="$build_dir/multica-custome"

echo "==> Building Multica custom daemon"
echo "    target:  $TARGET ($goos/$goarch)"
echo "    version: $version"
echo "    server:  $SERVER_URL"

(
  cd "$REPO_ROOT/server"
  CGO_ENABLED=0 GOOS="$goos" GOARCH="$goarch" \
    go build -trimpath \
      -ldflags "-s -w -X main.version=$version -X main.commit=$commit -X main.date=$build_date" \
      -o "$binary" ./cmd/multica
)

chmod 0755 "$binary"
local_sha="$(shasum -a 256 "$binary" | awk '{print $1}')"
remote_upload="/tmp/multica-custome.${timestamp}.new"

echo "==> Uploading binary ($local_sha)"
scp "${SSH_OPTS[@]}" "$binary" "$TARGET:$remote_upload"

ssh "${SSH_OPTS[@]}" "$TARGET" sh -s -- \
  "$remote_upload" "$timestamp" "$SERVER_URL" "$APP_URL" "$local_sha" <<'REMOTE'
set -eu

upload="$1"
timestamp="$2"
server_url="$3"
app_url="$4"
expected_sha="$5"

install_dir="$HOME/.local/bin"
backup_dir="$HOME/.multica/custom-daemon-backups"
binary="$install_dir/multica-custome"
launcher="$install_dir/multica"

mkdir -p "$install_dir" "$backup_dir"
chmod 0755 "$upload"

actual_sha="$(shasum -a 256 "$upload" | awk '{print $1}')"
if [ "$actual_sha" != "$expected_sha" ]; then
  echo "Checksum mismatch: expected $expected_sha, got $actual_sha" >&2
  exit 1
fi

if [ -e "$binary" ]; then
  cp -p "$binary" "$backup_dir/multica-custome.$timestamp"
fi
if [ -e "$launcher" ] && [ ! -L "$launcher" ]; then
  cp -p "$launcher" "$backup_dir/multica-launcher.$timestamp"
fi

mv "$upload" "$binary"
chmod 0755 "$binary"
ln -sfn multica-custome "$launcher"

"$binary" config set server_url "$server_url"
"$binary" config set app_url "$app_url"
"$binary" daemon restart --no-auto-update

echo
echo "Installed custom binary: $binary"
"$binary" --version
"$binary" daemon status
REMOTE

echo "==> Deployment complete"
echo "    Run: ops/scripts/verify-custom-daemon.sh $TARGET"
