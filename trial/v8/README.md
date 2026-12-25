# Blood and V8, a trial

A Blood program that starts V8, opens pages (an isolate and a context each), runs scripts, and lends
them a function written in Blood. `shim.c` is all that is between the two.

V8 comes prebuilt from https://github.com/denoland/rusty_v8, release v158.1.0, for macOS arm64 and
Linux arm64 and x86-64. It has C functions for most of V8. It is too large for this repository:

```sh
mkdir -p vendor/lib
gh release download v158.1.0 -R denoland/rusty_v8 -p librusty_v8_release_aarch64-apple-darwin.a.gz
shasum -a 256 *.gz   # f122dc10a7007ed2f7473c3f99abef18d728f78b12bbc110ebf3254bd5d21985
gunzip *.gz && mv librusty_v8*.a vendor/lib/libcyv8engine.a
blood build --release -o ./trial
./trial "1 + 2" "ask(21)" "null.x" pages
```

`Temporal` is a library in Rust that is not in there. It is switched off, and `temporal.c` stands
where the linker looks for it.

Measured on an M-series Mac: V8 starts in 0.5 ms, a page in 1 ms. A page takes 4.3 MB, ten more take
12 MB. The program has 43 MB without symbols. `fib(32)` takes 28 ms.
