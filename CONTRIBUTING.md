# Working on Cyclops

For suspected vulnerabilities, follow the [security policy](SECURITY.md) before opening a public issue.

The most useful thing you can send is a page that comes out wrong: [open an issue](https://github.com/jimnguyendev/cyclops/issues/new) with its address, or better, with a few lines of HTML that show the same mistake. That decides what is done next more than the [roadmap](docs/roadmap.md) does.

## Building

You need [Blood](https://blood-lang.org/) 0.0.30, a C compiler, stable Rust with Cargo, libvpx headers and a static archive, curl headers and Node 22 or newer for the build script and the tests. The first build fetches V8 (40 MB), as Deno publishes it for [rusty_v8](https://github.com/denoland/rusty_v8).

```sh
git clone https://github.com/jimnguyendev/cyclops && cd cyclops
# Apple Silicon with Rust installed
brew install libvpx curl
# On Debian or Ubuntu use libvpx-dev, libcurl4-openssl-dev and pkg-config.
blood toolchain install 0.0.30
export BLOOD_BIN_DIR="$HOME/.blood/toolchains/v0.0.30"
tools/dev.sh check          # check types, ownership and capabilities
tools/dev.sh build          # for trying things out, prints the path of the binary
tools/dev.sh release        # what is published, with the prelude already run
```

Cargo builds a static Temporal bridge from `native/temporal/Cargo.lock`. Keep its C ABI in sync with the V8 release in `tools/v8.sh`. The first build needs access to crates.io. The executable embeds Temporal and the VP8 decoder. Only explicit report transports load libcurl at runtime.

Run `CYCLOPS="$WORK/cyclops" node tools/native-media.mjs` and `CYCLOPS="$WORK/cyclops" node tools/engine.mjs` against the built executable. The local network fixture also requires Python with aioquic and the [optional SDK reader](native/h3/README.md). Set `CYCLOPS_BIN` and `CYCLOPS_H3_BIN` to the two executable paths and run `python3 tools/compat-network.py`.

## Finding your way

Start with the [agent roadmap](docs/roadmap.md) for product priorities. [docs/tour.md](docs/tour.md) follows a page from its address to its pixels and names the files. [docs/blood.md](docs/blood.md) collects what was learned about the language.

| Module | What it does |
| --- | --- |
| `src/url` | Addresses |
| `src/net` | HTTP/1.1, HTTP/2, cookies, CORS, WebSocket, in one event loop per thread |
| `src/packing` | Brotli, and the codes it shares with WebP |
| `src/html` | Bytes to a tree |
| `src/dom` | The tree |
| `src/css` | Style sheets and selectors |
| `src/layout` | The cascade, the boxes, and what is painted in which order |
| `src/paint` | Shapes, letters, shadows, and the files of images, fonts and PDFs |
| `src/v8` | What we want of V8, in C: values, pages, stacks for scripts that wait, the snapshot, code to keep |
| `src/js` | A page's machine: what scripts can ask the browser for |
| `src/js/prelude` | Web APIs, written in JavaScript |
| `src/page` | Loading, history, timers |
| `src/cdp` | The DevTools protocol, and the kernel that spreads tabs over threads |
| `src/mcp` | The Model Context Protocol, for agents |
| `src/js/tools` | Page extraction, visible passages and agent actions |
| `packaging` | Agent SDK, planning and release launcher |

The web APIs are in `src/js/prelude/*.js`. The build makes `src/js/prelude.blood` out of them, so do not edit that one.

## Landing page demo

The examples in `docs/demo` are standalone HTML pages. Run `node tools/demo.mjs ./cyclops` to refresh their screenshots, PDFs, extracted output and the browser copy of `src/js/tools/extract.js`. Serve `docs` over HTTP, then run `node tools/demo.mjs --check ./cyclops http://127.0.0.1:8000/` to exercise the samples and the live editor. Adjust the port to match your server.

## Tests

While working, `node tools/check.mjs changed --bin ./cyclops` runs only the tests near what you changed, in a few seconds. Before a pull request, run everything:

```sh
tools/dev.sh test                          # unit tests
node --test tools/tasks/*.test.mjs         # offline agent SDK tests
node tools/check.mjs --bin ./cyclops       # the groups below, several at a time, in about a minute
node tools/check.mjs full --bin ./cyclops  # and the large public suites, see docs/tour.md
```

Each group is a program of its own, for example `node tools/pages.mjs`. They test `./cyclops`, or what `CYCLOPS` names. Most take a part of a name as well, to run only some cases.

| `tools/` | |
| --- | --- |
| `pages.mjs` | Small pages with a known answer |
| `compare_js.mjs`, `fuzz_js.mjs` | The same scripts, and random programs, in Cyclops and in Node |
| `webcrypto.mjs` | Ciphers, signatures and keys, against those of Node |
| `boxes.mjs`, `hits.mjs`, `pictures.mjs` | Where everything is, what a click hits and what it looks like, against Chrome |
| `mouse.mjs` | Where a click puts the caret, and what double clicks and dragging select |
| `frames.mjs` | What a debugger sees of frames of the same origin, and clicks, keys and scripts in them |
| `sandbox.mjs` | What a page must not get at even if it breaks out of V8 |
| `origins.mjs` | What a page must not see of another site |
| `tls.mjs` | Servers that speak TLS in all kinds of ways, and somebody in between |
| `http2.mjs` | HTTP/2 against a real server, and against one that breaks its rules. `--measure` compares it with HTTP/1.1 |
| `proxies.mjs` | The web through proxies, with and without a password |
| `hostile.mjs` | Pages that try to crash the browser |
| `images.mjs`, `fonts.mjs` | Every format of images and fonts, whole and damaged |
| `houses.mjs` | Tabs on threads that must look like one browser |
| `mcp.mjs` | The tools for agents, on a small site |
| `profiles.mjs` | What must still be there after a restart |
| `code.mjs` | What V8 made of large scripts must be used the next time, and never what is damaged or somebody else's |
| `files.mjs` | What lies in files to save memory must come back as it was |
| `shots.mjs` | Pictures of pages with frames, and PDFs |
| `leaks.mjs` | Memory that must come back |
| `test262.mjs`, `html_spec.mjs`, `wasm_spec.mjs` | The official suites for JavaScript, HTML and WebAssembly |
| `wpt.mjs CHECKOUT [FOLDER …]` | The tests for the DOM and CSS that browsers share. `--save` keeps the results, and `--against` says what a change made better or worse |
| `encodings.mjs` | Makes `src/encodings/tables.blood` out of the tables of the Encoding Standard |
| `bench.mjs`, `measure.mjs` | How fast it is, and what a page costs while it is open |
| `gauge.mjs OLD NEW` | Whether a change made pages faster or smaller, and nothing else worse |
| `pack.mjs VERSION` | Makes the packages for Homebrew and npm out of a published version, and publishes nothing. `packaging/` has the Dockerfile |
| `follow_v8.mjs` | Whether there is a newer V8, and what it would change here. With a version it takes that one, builds, and runs every check |
| `profile.mjs` | Which functions of a page its scripts spend their time in |

A change that should make pages faster or smaller needs a number: `node tools/gauge.mjs OLD NEW`, with two binaries from `tools/dev.sh release`. A test that has never failed proves little, so let it fail once without your change.
