![Cyclops: a headless browser for agents, in one file, written in Blood](docs/card.jpg)

# Cyclops

A headless browser for agents, written in [Blood](https://blood-lang.org/). It loads a page, runs its JavaScript and prints the result, or opens a Chrome DevTools Protocol port for Puppeteer and Playwright.

There is no Chromium or WebKit inside. The HTML parser, the DOM and the web APIs, CSS, layout, painting, HTTP, WebSocket and the DevTools protocol are all in this repository, written from scratch. Two things are not: [V8](https://v8.dev/) runs the scripts, and Blood's own package speaks TLS. The result is a single file of 50 MB, 18 MB to download.

Up to version 0.6.0 the JavaScript engine was written from scratch too, with a compiler to machine code. It is still there to read, in the tag [`v0.6.0`](https://github.com/jimnguyendev/cyclops/tree/v0.6.0/src/js). Pages were slow with it whenever they had much to compute.

It is young. Read [what does not work](#what-does-not-work) before you depend on it.

## Try it

Download a program for Linux (x86-64 or arm64) or macOS (Apple silicon):

```sh
# or cyclops-linux-arm64, cyclops-macos-arm64
curl -fsSL https://github.com/jimnguyendev/cyclops/releases/latest/download/cyclops-linux-x86_64.tar.gz | tar xz
./cyclops/cyclops fetch https://example.com --text
```

The Linux programs are built and tested on Ubuntu 22.04 and need its glibc (2.35) or a newer one. On x86-64 they need a processor from 2013 or later (AVX2). `SHA256SUMS` is next to the downloads.

To build it yourself you need [Blood](https://blood-lang.org/) 0.0.23, a C compiler, and Node 22 or newer for the build script and the tests. The first build fetches V8 (40 MB), as Deno publishes it for [rusty_v8](https://github.com/denoland/rusty_v8):

```sh
git clone https://github.com/jimnguyendev/cyclops && cd cyclops
tools/dev.sh release        # prints the path of the binary
```

```sh
cyclops fetch https://example.com --markdown              # also --text, --links, --html
cyclops fetch https://example.com --eval 'document.title'
cyclops fetch https://example.com --text --console        # console and script errors on stderr
cyclops fetch https://example.com --screenshot page.png   # or .jpg; --full for the whole page
cyclops fetch https://example.com --pdf page.pdf
cyclops serve --port 9222                                 # DevTools protocol on 127.0.0.1
cyclops serve --profile-dir ./me                          # keeps cookies and storage in ./me
cyclops serve --block-private-networks                    # pages reach the open internet only
cyclops serve --ca-file company.pem                       # also trusts the certificates in this file
cyclops serve --files ./uploads                           # files for pages come only from ./uploads
cyclops serve --with-key                                  # only who knows the address can connect
```

`fetch` waits until nothing is loading and the timers of the next second have run. The page's clock jumps from timer to timer, so a `setTimeout` of 900 ms costs no time. `--wait MS` changes that second, and `--timeout MS` limits the whole run (30 seconds by default). Dates are in the time zone of the system, or the one that `TZ` names.

With `--profile-dir`, cookies that have a date, `localStorage`, IndexedDB and `caches` of the default context are there again the next time, even if the browser was killed. Cookies are written within a second, the rest at once. One browser at a time can use a profile. It holds logins in plain form, readable by your user only.

Large buffers of a page that sleeps, and bodies that a client may ask for, go into files without a name in the profile or in a folder of your own in `/tmp`. They are gone when the browser ends.

Use `--block-private-networks` when an agent opens addresses that others have written. Pages, redirects and WebSockets then cannot reach this machine, your local network or the metadata service of a cloud, whatever name they use for it.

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

Navigation, clicks, typing, locators, frames, `evaluate`, `exposeFunction`, request interception, cookies and separate contexts work in both.

Every tab runs on a thread of its own, together with its frames and the windows it opens. While one tab computes, the others answer within a millisecond. A script that never ends is stopped after 15 seconds.

## How fast it is

Median of 7 runs on an Apple M1 Max, against [obscura](https://github.com/h4ckf0r0day/obscura) 0.2.9, [moli](https://github.com/lexmount/moli) 1.1.36 and headless Chrome 159. The best of each row is bold.

| | Cyclops | obscura | moli | Chrome |
| --- | ---: | ---: | ---: | ---: |
| Install size | **48.9 MB** | 142.8 MB | 106.4 MB | 791.4 MB |
| Start and print a small page | 18.1 ms | **17.0 ms** | 26.6 ms | 522 ms |
| Large page, 5,000 elements | **32 ms** | 41 ms | 96 ms | 609 ms |
| App that renders 2,000 rows | **141 ms** | 2,383 ms | 285 ms | 604 ms |
| JavaScript computation | **34 ms** | 37 ms | 44 ms | 504 ms |
| `serve` until the first page answers | **18 ms** | 21 ms | 32 ms | 414 ms |
| Peak memory, large page | **35 MB** | 49 MB | 58 MB | 208 MB * |
| Memory with 10 large pages open | **84 MB** | 126 MB | 89 MB | 674 MB |

\* Chrome's largest process only. All its processes together take about 1,000 MB.

Differences of a few milliseconds are noise: Cyclops and obscura start equally fast and compute equally fast. Measured on 2026-12-25 with a build newer than 0.7.1. [docs/benchmarks.md](docs/benchmarks.md) has the method, and the memory and CPU figures.

## What works

- **JavaScript:** V8 15.8. 99.3% of the [test262](https://github.com/tc39/test262) tests that were run pass (40,368 of 40,660). Another 7,335 were skipped because they need `Temporal`, which is switched off, proposals that no browser has yet, or a test hook that Cyclops does not offer; the list is in `tools/test262.mjs`.
- **HTML:** parsed by the standard. 1,874 of 1,973 trees of the [tests that browsers share](https://github.com/web-platform-tests/wpt) come out right.
- **Pages:** DOM, events, forms, shadow DOM, custom elements, workers, `fetch`, `XMLHttpRequest`, streams, WebSocket, cookies, storage, IndexedDB, `caches`, and iframes with a JavaScript world of their own.
- **WebAssembly:** V8's too. On the [official suite](https://github.com/WebAssembly/testsuite) it passes 36,379 of 36,522 checks, as many as Node.
- **CSS:** selectors, the cascade, variables, `calc()`, and layout for blocks, text, flexbox, grid and positioned boxes. That is enough for clicks to land in the right place.
- **Screenshots:** PNG and JPEG, of the window, the whole page, an element or a clip, from the command line, Puppeteer and Playwright. Text, borders, shadows, gradients, transforms, masks, `clip-path`, SVG, PNG, JPEG, GIF and WebP images, the fonts that a page brings along, and the content of frames are painted. Pages of plain shapes differ from Chrome's in less than 0.1% of the pixels. Real sites look alike but not the same.
- **PDF:** `page.pdf()` and `--pdf FILE`, with print styles, page breaks, links and text that can be searched and copied. The text lies unseen over a picture of the sheet, so letters are pixels when enlarged.
- **Canvas:** two-dimensional, with real pixels: paths, text, gradients, patterns, shadows, all blend modes, `drawImage`, `getImageData`, `toBlob`, `createImageBitmap` and `OffscreenCanvas`. Pixels of other origins stay unreadable, as in any browser.
- **Real sites:** on 20 of 24 public sites it prints at least 97% of the words that Chrome does, among them react.dev, GitHub, MDN, Wikipedia and BBC News. Three of the others answer robots with something else.

## What does not work

- Headers and footers of a PDF, and `@page` rules.
- In screenshots: AVIF images and filters. A frame of the same origin stays empty once the page around it has reached into it.
- Text in the usual fonts needs them on the machine. On Linux install `fonts-liberation` and `fonts-dejavu`; without any, bars stand where the text is.
- WebGL, audio and video.
- `Temporal`, and the part of WebAssembly that lets a program wait for a promise (JSPI).
- Animations do not move. An element is shown as it is when its animation is over, and `animationend` and `transitionend` do not come.
- HTTP/2 and HTTP/3, and servers that only know ciphers from before AES-GCM.
- Sites behind a bot check, such as Cloudflare's. You get the check instead of the page. Cyclops does not hide that it is automated, and will not.
- Some large sites come out only in part.

The full list is in [docs/roadmap.md](docs/roadmap.md).

## Security

- Nobody has audited Blood's TLS package, nor the small client for TLS 1.2 here (`src/net/tls12.blood`). Do not use Cyclops for accounts you care about.
- Whoever reaches the DevTools port leads the browser. It listens on 127.0.0.1 and refuses web pages, but other programs on the same machine get in. With `--with-key` they do not: every address of the port then begins with a random key, `ws://127.0.0.1:9222/KEY/devtools/browser`. It is printed at the start and nowhere else.
- Pages are kept apart as in other browsers: a script reads answers, pictures, style rules and frames of another origin only if that server allows it. A page that replaces `JSON.parse` or `Map` to listen in on the browser's own scripts finds nothing there either, except for one thing: the text of style sheets of other sites.
- `fetch` and `serve` run in a sandbox of the operating system: Seatbelt on macOS, Landlock and seccomp on Linux. A page that breaks out of V8 finds a process that can write only into the profile, or without one into a folder in `/tmp`. It cannot start programs, look into others or stop them, or talk to socket files such as Docker's.
- What such a page can still do: use the network, and get at everything the browser itself holds, which is all tabs and the profile. It can read files too, with `serve`, since a client may name any file for an upload. But names in your home that begin with a dot stay closed, and so do `~/Library` on macOS, and `/run/secrets`, `/etc/shadow` and their like on Linux. A client that needs such a file names its folder with `--files DIR`, once or more often. Then only these folders, the profile and files of the system can be read. `fetch` always runs that way, unless the page is a file itself.
- On Linux the part about files needs kernel 5.13 or newer with Landlock. Cyclops says so when a part is missing, and goes on. What is made right in your home after the start cannot be read, since Landlock has to be told every name. `--no-sandbox` leaves all of it out.
- All tabs share one process. Blood checks every array access, which turns many memory bugs into a clean stop. Such a stop ends the tab and not the browser, and clients hear of it as `Inspector.targetCrashed`. A page that has lost four workers this way gets no more, and after 32 such stops the browser ends with 101, since their memory does not come back. V8 and the C code around it (`src/v8`) are not checked in this way, and what goes wrong there ends the whole browser. A page can take 2 GB for its objects and 2 GB for its buffers.

## Reading the code

Cyclops was written to learn how a browser works, so it is meant to be read. [docs/tour.md](docs/tour.md) goes through it in the order a page does. [docs/blood.md](docs/blood.md) collects what was learned about the language. [The story](https://jimnguyendev.github.io/cyclops/blog.html) tells how it was built, and why its own JavaScript engine had to go.

| Module | What it does | Lines |
| --- | --- | ---: |
| `src/url` | Addresses | 164 |
| `src/net` | HTTP/1.1, cookies, CORS, WebSocket, in one event loop per thread | 2,162 |
| `src/packing` | Brotli, and the codes it shares with WebP | 589 |
| `src/html` | Bytes to a tree | 2,196 |
| `src/dom` | The tree | 625 |
| `src/css` | Style sheets and selectors | 953 |
| `src/layout` | The cascade, the boxes, and what is painted in which order | 7,472 |
| `src/paint` | Shapes, letters, shadows, and the files of images, fonts and PDFs | 5,256 |
| `src/v8` | What we want of V8, in C: values, pages, stacks for scripts that wait, the snapshot | 1,660 |
| `src/js` | A page's machine: what scripts can ask the browser for | 2,178 |
| `src/js/prelude` | Web APIs, written in JavaScript | 5,502 |
| `src/unicode` | Character tables, mostly generated | 3,821 |
| `src/page` | Loading, history, timers | 1,423 |
| `src/cdp` | The DevTools protocol, and the kernel that spreads tabs over threads | 2,725 |

## Tests

```sh
tools/dev.sh test                          # unit tests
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
| `sandbox.mjs` | What a page must not get at even if it breaks out of V8 |
| `origins.mjs` | What a page must not see of another site |
| `tls.mjs` | Servers that speak TLS in all kinds of ways, and somebody in between |
| `hostile.mjs` | Pages that try to crash the browser |
| `images.mjs`, `fonts.mjs` | Every format of images and fonts, whole and damaged |
| `houses.mjs` | Tabs on threads that must look like one browser |
| `profiles.mjs` | What must still be there after a restart |
| `files.mjs` | What lies in files to save memory must come back as it was |
| `shots.mjs` | Pictures of pages with frames, and PDFs |
| `leaks.mjs` | Memory that must come back |
| `test262.mjs`, `html_spec.mjs`, `wasm_spec.mjs` | The official suites for JavaScript, HTML and WebAssembly |
| `bench.mjs`, `measure.mjs` | How fast it is, and what a page costs while it is open |
| `gauge.mjs OLD NEW` | Whether a change made pages faster or smaller, and nothing else worse |
| `profile.mjs` | Which functions of a page its scripts spend their time in |


## License

[MIT](LICENSE). The programs also contain V8 and its libraries, whose licenses are in [LICENSES-V8](LICENSES-V8). Not affiliated with Marvel or Disney.
