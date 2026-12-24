![Cyclops: a headless browser for agents, written from scratch in Blood](docs/card.jpg)

# Cyclops

A headless browser for agents, written from scratch in [Blood](https://blood-lang.org/). It loads a page, runs its JavaScript and prints the result, or opens a Chrome DevTools Protocol port for Puppeteer and Playwright.

There is no Chromium, V8 or WebKit inside. The HTML parser, the JavaScript engine, CSS, layout, HTTP, WebSocket and the DevTools protocol are all in this repository. The one library is Blood's own TLS package. The result is a single 5 MB file.

It is young. Read [what does not work](#what-does-not-work) before you depend on it.

## Try it

You need [Blood](https://blood-lang.org/) 0.0.21 and Node 22 or newer (Node only for the build script and the tests). Developed and tested on macOS arm64; nothing else has been tried yet.

```sh
git clone https://github.com/jimnguyendev/cyclops && cd cyclops
tools/dev.sh build          # prints the path of the binary
```

```sh
cyclops fetch https://example.com --markdown              # also --text, --links, --html
cyclops fetch https://example.com --eval 'document.title'
cyclops fetch https://example.com --text --console        # console and script errors on stderr
cyclops serve --port 9222                                 # DevTools protocol on 127.0.0.1
```

`fetch` waits until nothing is loading and the timers of the next second have run. The page's clock jumps from timer to timer, so a `setTimeout` of 900 ms costs no time. `--wait MS` changes that second, and `--timeout MS` limits the whole run (30 seconds by default).

### With Puppeteer

```js
import puppeteer from "puppeteer-core";

const browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9222" });
const page = await browser.newPage();
await page.goto("https://news.ycombinator.com");
console.log(await page.$$eval(".titleline > a", (links) => links.map((a) => a.textContent)));
```

### With Playwright

```js
import { chromium } from "playwright-core";

const browser = await chromium.connectOverCDP("http://127.0.0.1:9222");
const page = await (await browser.newContext()).newPage();
await page.goto("https://example.com");
await page.getByRole("link").click();
await page.waitForURL(/iana/);
```

Navigation, clicks, typing, locators, `evaluate`, `exposeFunction`, request interception, cookies and separate contexts work in both.

## How fast it is

Median of 7 runs on an Apple M1 Max, against [obscura](https://github.com/h4ckf0r0day/obscura) 0.2.9, [moli](https://github.com/lexmount/moli) 1.1.35 and headless Chrome 159. The best of each row is bold.

| | Cyclops | obscura | moli | Chrome |
| --- | ---: | ---: | ---: | ---: |
| Install size | **5.1 MB** | 142.8 MB | 108.0 MB | 791.4 MB |
| Start and print a small page | **18.3 ms** | 18.4 ms | 31.0 ms | 544 ms |
| Large page, 5,000 elements | **39 ms** | 40 ms | 91 ms | 663 ms |
| App that renders 2,000 rows | **260 ms** | 2,377 ms | 291 ms | 667 ms |
| JavaScript computation | 115 ms | **37 ms** | 45 ms | 548 ms |
| `serve` until the first page answers | 28 ms | **20 ms** | 32 ms | 448 ms |
| Peak memory, large page | **22 MB** | 49 MB | 58 MB | 210 MB * |
| Memory with 10 large pages open | 157 MB | 129 MB | **88 MB** | 704 MB |

\* Chrome's largest process only. All its processes together take about 1,000 MB.

The first two browsers are a tie at starting and on the large page: the gap is smaller than the noise.

Cyclops interprets JavaScript. The others use V8, which compiles it to machine code. So Cyclops is good at starting, parsing and changing pages, and slow at long computations. [docs/benchmarks.md](docs/benchmarks.md) has the method, the memory and CPU figures, and more places where it loses.

## What works

- **JavaScript:** 96.0% of the [test262](https://github.com/tc39/test262) tests that were run (37,099 of 38,644). Another 9,351 were skipped because they need features Cyclops does not have or a test hook it does not offer; the list is in `tools/test262.mjs`. Classes, generators, async functions, modules, proxies, BigInt, typed arrays and Unicode regular expressions are in.
- **Pages:** DOM, events, forms, shadow DOM, custom elements, `fetch`, `XMLHttpRequest`, streams, WebSocket, cookies, storage, IndexedDB, two-dimensional canvas.
- **WebAssembly:** all of version 2 with vectors, interpreted. On the [official suite](https://github.com/WebAssembly/testsuite) it passes 36,377 of 36,522 checks and Node 36,379; most of what both fail is newer than either.
- **CSS:** selectors, the cascade, variables, `calc()`, and layout for blocks, text, flexbox, grid and positioned boxes. That is enough for clicks to land in the right place.
- **Real sites:** on 15 of 24 public sites it prints at least 97% of the words that Chrome does, among them react.dev, GitHub, MDN, Wikipedia and Hacker News.

## What does not work

- Screenshots and PDF. Cyclops knows where boxes are but never paints them.
- WebGL, audio and video.
- HTTP/2 and HTTP/3, and servers that offer nothing newer than TLS 1.2.
- An iframe has no JavaScript world of its own.
- Sites behind a bot check, such as Cloudflare's. You get the check instead of the page. Cyclops does not hide that it is automated, and will not.
- Some large sites come out only in part.

The full list is in [docs/roadmap.md](docs/roadmap.md).

## Security

- Blood's TLS package has not been audited and speaks TLS 1.3 only. Do not use Cyclops for accounts you care about.
- The DevTools port has no password. It listens on 127.0.0.1 and refuses web pages that try to connect, but any program on the same machine can use it.
- Pages do not run in a sandbox of the operating system. Blood checks every array access, which turns many memory bugs into a clean stop, and each page has a memory limit of 512 MB.

## Reading the code

Cyclops was written to learn how a browser works, so it is meant to be read. [docs/tour.md](docs/tour.md) goes through it in the order a page does. [docs/blood.md](docs/blood.md) collects what was learned about the language. [How it was built](https://jimnguyendev.github.io/cyclops/blog.html) tells the story, mistakes included.

| Module | What it does | Lines |
| --- | --- | ---: |
| `src/url` | Addresses | 147 |
| `src/net` | HTTP/1.1, cookies, CORS, WebSocket, in one event loop | 1,233 |
| `src/html` | Bytes to a tree | 542 |
| `src/dom` | The tree | 462 |
| `src/css` | Style sheets and selectors | 722 |
| `src/layout` | The cascade and the boxes | 2,120 |
| `src/js` | Parser, bytecode compiler, virtual machine, garbage collector, built-ins | 13,421 |
| `src/js/prelude` | Web APIs, written in JavaScript | 5,404 |
| `src/wasm` | WebAssembly: checking, translation to registers, the interpreter | 2,825 |
| `src/regex` | Regular expressions | 1,003 |
| `src/unicode` | Character tables, mostly generated | 3,788 |
| `src/page` | Loading, history, timers | 961 |
| `src/cdp` | The DevTools protocol | 1,853 |

## Tests

```sh
tools/dev.sh test                                  # unit tests
node tools/compare_js.mjs                          # the same scripts in Cyclops and in Node
node tools/fuzz_js.mjs                             # random programs, compared with Node
node tools/test262.mjs PATH_TO_TEST262             # the official JavaScript suite
CYCLOPS=./cyclops node tools/pages.mjs              # small pages with a known answer
node tools/wasm_spec.mjs PATH_TO_SUITE PATH_TO_WABT # the official WebAssembly suite
BIN=./cyclops node tools/hostile.mjs               # pages that try to crash the browser
node tools/bench.mjs --ours PATH_TO_BINARY
```

## License

[MIT](LICENSE). Not affiliated with Marvel or Disney.
