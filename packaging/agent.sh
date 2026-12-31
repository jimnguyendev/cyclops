#!/bin/sh
# Resolve npm's bin symlink. Keep MCP stdout free of installer diagnostics.
set -eu
root=$(node -p 'require("node:path").resolve(require("node:fs").realpathSync(process.argv[1]), "../..")' "$0")
version=$(node -p 'require(process.argv[1]).version' "$root/package.json")
dir="${XDG_CACHE_HOME:-$HOME/.cache}/cyclops/$version"
bin="${CYCLOPS_BIN:-$dir/cyclops}"
if [ -z "${CYCLOPS_BIN:-}" ] && [ ! -x "$bin" ]; then
  CYCLOPS_VERSION=v"$version" CYCLOPS_DIR="$dir" sh "$root/install.sh" >&2
fi
if [ "${1:-}" = demo ]; then
  shift
  CYCLOPS="$bin" exec node "$root/tools/export-learning.mjs" "$@"
fi
exec "$bin" "$@"
