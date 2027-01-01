#!/bin/sh
# Builds and checks without touching the compiler's store in the checkout, so several
# checkouts can work at the same time.   tools/dev.sh check | build | release | test [names]
set -e
here=$(cd "$(dirname "$0")/.." && pwd)
work=${WORK:-/tmp/cyclops-$(printf %s "$here" | cksum | cut -d' ' -f1)}
export PATH="${BLOOD_BIN_DIR:-$HOME/.blood/bin}:$PATH" LC_ALL=C
# The compiler takes every core it can get. Leave some, and let one checkout compile at a time.
export BLOOD_JOBS="${BLOOD_JOBS:-3}"
[ -z "$CYCLOPS_LOCKED" ] && [ -x /usr/bin/lockf ] && CYCLOPS_LOCKED=1 exec /usr/bin/lockf -k /tmp/cyclops-build.lock nice -n 10 "$0" "$@"
node "$here/tools/embed_prelude.mjs"
mkdir -p "$work" && cp "$here/package.blood" "$here/package.lock" "$work/" && rm -rf "$work/src" && cp -R "$here/src" "$work/src"
sh "$here/tools/v8.sh" "$work/vendor/lib"
# Link the Temporal ABI expected by rusty_v8. Cargo.lock pins the matching data crates.
# A local rustup toolchain can be kept in the build cache without changing PATH.
if ! command -v cargo >/dev/null && [ -x "$HOME/.cache/cyclops-v8/rust/cargo/bin/cargo" ]; then
  export CARGO_HOME="$HOME/.cache/cyclops-v8/rust/cargo" RUSTUP_HOME="$HOME/.cache/cyclops-v8/rust/rustup" PATH="$HOME/.cache/cyclops-v8/rust/cargo/bin:$PATH"
fi
cargo build --locked --release --quiet --manifest-path "$here/native/temporal/Cargo.toml" --target-dir "$work/temporal"
cp "$work/temporal/release/libcytemporal.a" "$work/vendor/lib/"
# Prefer a static decoder so the binary can be copied without runtime libraries.
if [ "$(uname -s)" = Darwin ]; then
  vpx=${VPX_PREFIX:-$(brew --prefix libvpx)}
  vpxtree="$vpx/lib"
else
  vpx=${VPX_PREFIX:-$(pkg-config --variable=prefix vpx)}
  # The libdir of pkg-config is wrong on Debian and Ubuntu, which keep a folder for each architecture.
  vpxtree=${VPX_LIB_DIR:-$(dirname "$(cc -print-file-name=libvpx.a)")}
fi
cp -R "$vpx/include/vpx" "$work/src/v8/"
cp -f "$vpxtree/libvpx.a" "$work/vendor/lib/libcyvpx.a"
cd "$work"
# Blood's TLS package comes from its repository, once for each machine.
blood pkg fetch --offline </dev/null >log.txt 2>&1 || blood pkg fetch </dev/null >log.txt 2>&1 || { cat log.txt; exit 1; }
run() { if "$@" </dev/null >log.txt 2>&1; then ok=0; else ok=1; fi; grep -v "^query" log.txt | $trim; return $ok; }
trim="head -80"
case "$1" in
  build | release)
    run blood build cyclops.main --release -o ./cyclops
    if [ "$1" = release ]; then # once more, with the prelude as it is after it has run
      ./cyclops write-image
      mv image.bin src/v8/image.bin && touch src/v8/image.c
      run blood build cyclops.main --release -o ./cyclops
      strip cyclops 2>/dev/null; [ "$(uname -s)" != Darwin ] || codesign -f -s - cyclops 2>/dev/null
    fi
    said=$(./cyclops js --console /dev/null)
    [ "$said" = "=> undefined" ] || { echo "the prelude is broken: $said"; exit 1; }
    echo "$work/cyclops" ;;
  test) shift; trim="tail -30"; run blood test "$@" ;;
  *) run blood check --all-errors ;;
esac
