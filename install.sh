#!/bin/sh
# Downloads the latest Cyclops, compares its checksum and puts it into ~/.local/bin.
#
#   curl -fsSL https://raw.githubusercontent.com/jimnguyendev/cyclops/main/install.sh | sh
#
# CYCLOPS_VERSION=v0.7.1 takes another version, CYCLOPS_DIR=/usr/local/bin another place.
set -eu
say() { printf '%s\n' "$*" >&2; }
fail() { say "cyclops: $*"; exit 1; }

case "$(uname -s) $(uname -m)" in
  "Darwin arm64") name=macos-arm64 ;;
  "Linux x86_64") name=linux-x86_64 ;;
  "Linux aarch64" | "Linux arm64") name=linux-arm64 ;;
  *) fail "there is no program for $(uname -s) $(uname -m)" ;;
esac
file=cyclops-$name.tar.gz to=${CYCLOPS_DIR:-$HOME/.local/bin} version=${CYCLOPS_VERSION:-latest}
from=https://github.com/jimnguyendev/cyclops/releases
if [ "$version" = latest ]; then from=$from/latest/download; else from=$from/download/$version; fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
curl -fsSL "$from/$file" -o "$work/$file" || fail "cannot load $from/$file"
curl -fsSL "$from/SHA256SUMS" -o "$work/SHA256SUMS" || fail "cannot load $from/SHA256SUMS"
if command -v sha256sum >/dev/null; then sum=$(sha256sum "$work/$file"); else sum=$(shasum -a 256 "$work/$file"); fi
grep -q "^${sum%% *} .*$file\$" "$work/SHA256SUMS" || fail "the checksum of $file is wrong"

tar -xzf "$work/$file" -C "$work"
mkdir -p "$to"
# Under a new name first: a system may kill a running program whose file is written over.
stage=$(mktemp "$to/.cyclops.XXXXXX")
trap 'rm -rf "$work"; rm -f "$stage"' EXIT
cp "$work/cyclops/cyclops" "$stage" && chmod 755 "$stage" && mv -f "$stage" "$to/cyclops"
"$to/cyclops" --version >/dev/null || fail "$to/cyclops does not run here. On Linux it needs glibc 2.35 or newer"
say "$("$to/cyclops" --version) is in $to"
case ":$PATH:" in *":$to:"*) ;; *) say "Add it to your PATH: export PATH=\"$to:\$PATH\"" ;; esac
