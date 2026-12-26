<p align="center">
  <a href="https://jimnguyendev.github.io/cyclops/"><img src="docs/drawn.png" alt="The front page of Cyclops, as Cyclops itself draws it" width="860"></a><br>
  <sub>This picture was taken by Cyclops: <code>cyclops fetch https://jimnguyendev.github.io/cyclops/ --screenshot page.png</code></sub>
</p>

<h1 align="center">Cyclops</h1>

<p align="center">
<strong>A headless browser for AI agents that also sees the page.</strong><br>
Not a Chromium fork, not a WebKit patch. Written from scratch in <a href="https://blood-lang.org/">Blood</a>, in one file of 50 MB.
</p>

<p align="center">
  <a href="https://github.com/jimnguyendev/cyclops/releases/latest"><img src="https://img.shields.io/github/v/release/jimnguyendev/cyclops" alt="Release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/jimnguyendev/cyclops" alt="MIT license"></a>
</p>

- **Small and quick.** It prints a small page in 23 ms, where Chrome's headless shell takes 206.
- **It paints.** Real screenshots and PDFs, with fonts, images, gradients and shadows, and no Chrome installed.
- **Speaks to agents.** `cyclops mcp` gives Claude Code, Codex, Cursor and others a browser with seven tools.
- **Works with what you have.** Puppeteer and Playwright connect to it as they do to Chrome.
- **Behind a fence.** Pages run inside a sandbox of the operating system, on macOS and Linux.

> [!WARNING]
> Cyclops is a few days old, and nobody has audited it. Do not use it for accounts you care about, and read [what does not work](#what-does-not-work) before you depend on it.

## Quick start

On macOS (Apple silicon) or Linux (x86-64 and arm64):

```sh
curl -fsSL https://raw.githubusercontent.com/jimnguyendev/cyclops/main/install.sh | sh
cyclops fetch https://example.com --markdown
```

The [script](install.sh) compares the checksum and puts one file into `~/.local/bin`. You can also take the archives from the [releases](https://github.com/jimnguyendev/cyclops/releases/latest), or [build it yourself](CONTRIBUTING.md#building). Linux needs glibc 2.35 (Ubuntu 22.04) or newer, and on x86-64 a processor from 2013 or later.

> [!TIP]
> Working with Claude Code, Codex, Cursor or another agent? Tell it: *Set up Cyclops from https://github.com/jimnguyendev/cyclops and read its README.*

### Read a page

```sh
cyclops fetch https://example.com --markdown              # also --text, --links, --html
cyclops fetch https://example.com --eval 'document.title'
cyclops fetch https://example.com --screenshot page.png   # or .jpg; --full for the whole page
cyclops fetch https://example.com --pdf page.pdf
cyclops fetch https://example.com --text --console        # console and script errors on stderr
```

`fetch` waits until nothing is loading and the timers of the next second have run. The page's clock jumps from timer to timer, so a `setTimeout` of 900 ms costs no time. `--wait MS` changes that second, and `--timeout MS` limits the whole run (30 seconds by default).

### Give it to an agent

> [!NOTE]
> New, and not in 0.7.2: it comes with the next release. Until then [build it yourself](CONTRIBUTING.md#building).

`cyclops mcp` is a [Model Context Protocol](https://modelcontextprotocol.io/) server on standard input and output. It comes with 0.7.3; until that is out, build it [from source](CONTRIBUTING.md). For Claude Code:

```sh
claude mcp add cyclops -- cyclops mcp
```

Most other clients want the same as JSON:

```json
{ "mcpServers": { "cyclops": { "command": "cyclops", "args": ["mcp"] } } }
```

| Tool | |
| --- | --- |
| `open` | Opens an address and returns the page as Markdown |
| `read` | Returns it again, as Markdown, text, links, or only what can be clicked and filled in |
| `click`, `type` | Work with what was read, and return what is new on the page |
| `look` | A picture of the window, one element or the whole page |
| `run` | A script, for the rest |
| `close` | Closes a page |

Links, buttons and fields carry a mark in the Markdown, `[Sign in](/login){e9}`, and `click` takes `e9`. So an agent neither guesses selectors nor needs a picture to find a button. Nor does it wait: every answer comes when the page has come to rest, and the page's clock runs ahead to its next timer. Several agents can share one server, since every call names its page.

It opens no port. Pages read no files unless `--files DIR` names a folder, and `--profile-dir`, `--block-private-networks` and `--ca-file` work [as with `serve`](#drive-it-with-puppeteer-or-playwright). There is a [skill](skills/cyclops/SKILL.md) that tells an agent when to use which command: copy the folder `skills/cyclops` to where your agent looks for skills, such as `~/.claude/skills`.

### Drive it with Puppeteer or Playwright

```sh
cyclops serve --port 9222                                 # DevTools protocol on 127.0.0.1
```

```js
import puppeteer from "puppeteer-core";

const browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9222" });
const page = await browser.newPage();
await page.goto("https://news.ycombinator.com");
console.log(await page.$$eval(".titleline > a", (links) => links.map((a) => a.textContent)));
```

<details>
<summary>The same port with Playwright</summary>

```js
import { chromium } from "playwright-core";

const browser = await chromium.connectOverCDP("http://127.0.0.1:9222");
const page = await (await browser.newContext()).newPage();
await page.goto("https://example.com");
await page.getByRole("link").click();
await page.waitForURL(/iana/);
```
</details>

Navigation, clicks, typing, locators, frames, `evaluate`, `exposeFunction`, request interception, cookies and separate contexts work in both. Every tab has a thread of its own: while one computes, the others answer within a millisecond.

| Option of `serve` | |
| --- | --- |
| `--profile-dir ./me` | Keeps cookies, `localStorage`, IndexedDB and `caches` in `./me`, even if the browser is killed. Works with `fetch` too |
| `--block-private-networks` | Pages reach the open internet only. For agents that open addresses from strangers |
| `--with-key` | Only who knows the address of the port can connect |
| `--files ./uploads` | Files for pages come only from `./uploads` |
| `--proxy http://name:password@host:3128` | Reaches the web through a proxy, `socks5://` works too. `--no-proxy .company.com,10.0.0.5` names what is reached without. In 0.7.3 and later |
| `--ca-file company.pem` | Also trusts the certificates in this file |

## Benchmarks

The fastest of 21 runs on an Apple M1 Max, on pages of our own from a local server; memory is the median of 7. Cyclops is a build of `main`; the release 0.7.2 takes 141 ms for the app and 760 ms for the text of the large page. The best of each row is bold, and so is what comes within a millisecond or so.

| | Cyclops | Blood Browser | Lightpanda | obscura | moli | Chrome headless shell | Chrome |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Install size | 50.5 MB | **24.8 MB** | 92.6 MB | 142.8 MB | 106.4 MB | 216.4 MB | 791.4 MB |
| Start and print a small page | 23 ms | **7 ms** | 23 ms | 17 ms | 26 ms | 206 ms | 520 ms |
| Large page, 5,000 elements | 36 ms | **15 ms** | 39 ms | 39 ms | 86 ms | 319 ms | 616 ms |
| Text of that page | 99 ms | 261 ms | **40 ms** | **39 ms** | 804 ms | 315 ms | 609 ms |
| App that renders 2,000 rows | **70 ms** | 80 ms | **71 ms** | 2,323 ms | 274 ms | 319 ms | 600 ms |
| JavaScript computation | 38 ms | 57 ms | 40 ms | **34 ms** | 42 ms | 218 ms | 521 ms |
| `serve` until the first page answers | 25 ms | **9 ms** | 23 ms | 19 ms | 29 ms | 157 ms | 408 ms |
| Peak memory, large page | 40 MB | **27 MB** | 30 MB | 49 MB | 58 MB | 114 MB * | 208 MB * |
| Memory with 10 large pages open | 93 MB | 230 MB | **38 MB** | 127 MB | 88 MB | 501 MB | 677 MB |

\* Chrome's largest process only. All its processes together take about 380 MB in the headless shell and 1,000 MB in full Chrome.

A few milliseconds are noise. [Blood Browser](https://github.com/context-dot-dev/blood-browser), written in Blood too, starts sooner, is smaller, and is ahead on the large page. [Lightpanda](https://github.com/lightpanda-io/browser) is as fast on the app and holds open pages in less than half the memory. It does not paint pages the way they look: its pictures have the text in its place, without colors or images. Measured on 2026-12-26; [docs/benchmarks.md](docs/benchmarks.md) has the method and every number, and `tools/bench.mjs` repeats it on your machine.

## What works

- **JavaScript and WebAssembly:** [V8](https://v8.dev/) 15.8. 99.3% of the [test262](https://github.com/tc39/test262) tests that were run pass (40,368 of 40,660; 7,335 were skipped, and `tools/test262.mjs` says why).
- **Pages:** DOM, events, forms, shadow DOM, custom elements, workers, `fetch`, streams, WebSocket, cookies, storage, IndexedDB, `caches`, and iframes with a world of their own.
- **HTML:** 1,875 of 1,973 trees of the [tests that browsers share](https://github.com/web-platform-tests/wpt) come out right.
- **CSS:** selectors, the cascade, variables, `calc()`, counters, blocks, text, flexbox, grid, tables, and positioned boxes, also those that stick.
- **Screenshots:** PNG and JPEG, of the window, the whole page, an element or a clip. Pages of plain shapes differ from Chrome's in less than 0.1% of the pixels. Real sites look alike but not the same.
- **PDF:** with print styles, page breaks, links, and text that can be searched and copied.
- **Canvas:** two-dimensional, with real pixels, and `OffscreenCanvas`.
- **Real sites:** on 20 of 24 public sites it prints at least 97% of the words that Chrome does, among them react.dev, GitHub, MDN, Wikipedia and BBC News. Three of the others answer robots with something else.

## What does not work

- HTTP/3, and servers that only know ciphers from before AES-GCM.
- WebGL, audio and video.
- Animations do not move. An element is shown as it is when its animation is over. `animationend` and `transitionend` come at their time.
- A picture that no script listens to or asks about is not fetched until a screenshot needs it. If a script first asks for its size after the page has loaded, the answer is a guess, and right a moment later.
- In screenshots, AVIF images and the text in SVG files. In a PDF, headers, footers and `@page` rules.
- `Temporal`, and WebAssembly that waits for a promise (JSPI).
- Text needs the usual fonts on the machine. On Linux install `fonts-liberation`, `fonts-dejavu` and, for emoji, `fonts-noto-color-emoji`; without any, bars stand where the text is.
- Sites behind a bot check, such as Cloudflare's. You get the check instead of the page. Cyclops does not hide that it is automated, and will not.
- Some large sites come out only in part.

[docs/roadmap.md](docs/roadmap.md) says what comes next. A page that comes out wrong for you moves up: [send its address](https://github.com/jimnguyendev/cyclops/issues/new).

## Security

`fetch`, `serve` and `mcp` give up what they do not need before the first page is loaded: Seatbelt on macOS, Landlock and seccomp on Linux. Pages of different sites are kept apart as in other browsers. Three limits matter most:

- All tabs share one process, so a hole in V8 reaches every tab and the profile.
- Nobody has audited the TLS code.
- Whoever reaches the DevTools port leads the browser. It listens on 127.0.0.1 only, and `--with-key` keeps other programs of the machine out.

[docs/security.md](docs/security.md) has the whole list, and what to switch on for pages from strangers.

## Inside

The HTML parser, the DOM and the web APIs, CSS, layout, painting, HTTP, WebSocket and the DevTools protocol are all in this repository, written from scratch. Two things are not: V8 runs the scripts, and Blood's own package speaks TLS 1.3.

Up to version 0.6.0 the JavaScript engine was written from scratch too, with a compiler to machine code. It is still there to read, in the tag [`v0.6.0`](https://github.com/jimnguyendev/cyclops/tree/v0.6.0/src/js). [The story](https://jimnguyendev.github.io/cyclops/blog.html) tells why it had to go.

Cyclops was written to learn how a browser works, so it is meant to be read. [A tour](docs/tour.md) follows a page from its address to its pixels, with something to try at every stop. [CONTRIBUTING.md](CONTRIBUTING.md) has the build, the modules and the tests.

## License

[MIT](LICENSE). The programs also contain V8 and its libraries, whose licenses are in [LICENSES-V8](LICENSES-V8). Not affiliated with Marvel or Disney.
