#!/bin/sh
# Puts V8 as a library where the linker looks for it.   tools/v8.sh DIR
#
# To build V8 takes hours and 100 GB. Deno does it for its `rusty_v8` and publishes the result, so
# that is what we take: one certain version, known by its digest, and kept for all checkouts.
set -e
version=v158.1.0
case "$(uname -s)-$(uname -m)" in
  Darwin-arm64) name=aarch64-apple-darwin digest=f122dc10a7007ed2f7473c3f99abef18d728f78b12bbc110ebf3254bd5d21985 ;;
  *) echo "there is no V8 for $(uname -s) on $(uname -m) in tools/v8.sh yet" >&2; exit 1 ;;
esac
store="${CYCLOPS_V8:-$HOME/.cache/cyclops-v8}/$version-$name"
file="$store/libcyv8engine.a"
if [ ! -f "$file" ]; then
  mkdir -p "$store"
  [ -f "$store/lib.gz" ] || curl -fL --retry 3 -o "$store/lib.gz" "https://github.com/denoland/rusty_v8/releases/download/$version/librusty_v8_release_$name.a.gz"
  got=$( (sha256sum "$store/lib.gz" 2>/dev/null || shasum -a 256 "$store/lib.gz") | cut -d' ' -f1)
  [ "$got" = "$digest" ] || { rm -f "$store/lib.gz"; echo "V8 is not what it should be: $got" >&2; exit 1; }
  gunzip -c "$store/lib.gz" >"$file.new" && mv "$file.new" "$file" && rm "$store/lib.gz"
fi
mkdir -p "$1"
# The linker of Blood follows no symbolic links.
[ "$1/libcyv8engine.a" -ef "$file" ] || ln -f "$file" "$1/" 2>/dev/null || cp -f "$file" "$1/"
