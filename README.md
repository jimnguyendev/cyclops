<p align="center">
  <a href="https://jimnguyendev.github.io/cyclops/"><img src="docs/drawn.png" alt="The front page of Cyclops, as Cyclops itself draws it" width="860"></a><br>
  <sub>This picture was taken by Cyclops: <code>cyclops fetch https://jimnguyendev.github.io/cyclops/ --screenshot page.png</code></sub>
</p>

<h1 align="center">Cyclops</h1>

<p align="center">
<strong>A headless browser for AI agents to run multi-step workflows and verify results.</strong><br>
Built in <a href="https://blood-lang.org/">Blood</a> with V8. Runs without Chromium.
</p>

<p align="center">
  <a href="https://github.com/jimnguyendev/cyclops/releases/latest"><img src="https://img.shields.io/github/v/release/jimnguyendev/cyclops" alt="Release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/jimnguyendev/cyclops" alt="MIT license"></a>
</p>

**[Cyclops v0.19.0](https://github.com/jimnguyendev/cyclops/releases/tag/v0.19.0) renders dashboards and exports multi-page PDFs.** Capture a full-page PNG and a searchable PDF from the same tab. [Vector printing](docs/integrations.md#selectable-text-and-complex-dashboards) keeps text sharp and lets you set the resolution of rasterized regions. The [report SDK](docs/integrations.md#smaller-pdfs-and-repeated-exports) can reuse a warm dashboard and verify the data revision before and after printing.

This release also adds [local WebDriver commands](docs/integrations.md#local-webdriver), native Temporal support and VP8 decoding. [See the rendering limits](#what-does-not-work) and [compare the three-page dashboard benchmark with Chromium](docs/trials/dashboard-native.md).

[Compare task costs](https://jimnguyendev.github.io/cyclops/#cost) · [Try the demo without installing](https://jimnguyendev.github.io/cyclops/#demo)

- **Repeat a verified workflow.** Reuse a plan with a different input and check the result before you save it.
- **It paints.** Real screenshots and PDFs, with fonts, images, gradients and shadows, and no Chrome installed.
- **Speaks to agents.** `cyclops mcp` gives Claude Code, Codex, Cursor and others a browser with nine tools.
- **Works with what you have.** Puppeteer and Playwright connect to it as they do to Chrome.
- **Behind a fence.** Pages run inside a sandbox of the operating system, on macOS and Linux.

> [!WARNING]
> Cyclops is experimental and unaudited. Do not use it for accounts you care about, and read [what does not work](#what-does-not-work) before you depend on it.

## Quick start

Run the [learning dashboard demo](docs/integrations.md#export-a-learning-dashboard) with Node 22+ on Apple silicon or Linux x86-64/arm64. It uses sample data and prints the directory containing `report.html`, `dashboard.png` and `report.pdf`.

```sh
npx -y --package=https://github.com/jimnguyendev/cyclops/releases/download/v0.19.0/cyclops-agent.tgz cyclops demo
```

From a checkout, run `packaging/agent.sh demo`. Set `CYCLOPS_BIN` to an absolute path to use a [local build](CONTRIBUTING.md#building).

[Three local tasks](docs/agent-cost.md) took 4 model calls with short plans, down from 9 one action at a time. The measurements include a failed first experiment and the assumptions behind the estimated cost.

[Try Cyclops without installing it](https://jimnguyendev.github.io/cyclops/#demo).
Compare screenshots and PDFs with the Markdown, text and links from three pages, or paste HTML to run the extractor in your browser.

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
cyclops fetch https://example.com --screenshot page.png --size 390x844x3
cyclops fetch https://example.com --pdf page.pdf
cyclops fetch https://example.com --pdf report.pdf --pdf-options '{"preferCSSPageSize":true}'
cyclops fetch https://example.com --text --console        # console and script errors on stderr
```

`fetch` waits until nothing is loading and the timers of the next second have run. The page's clock jumps from timer to timer, so a `setTimeout` of 900 ms costs no time. `--wait MS` changes that second, and `--timeout MS` limits the whole run (30 seconds by default).

### Give it to an agent

`cyclops mcp` is a [Model Context Protocol](https://modelcontextprotocol.io/) server on standard input and output. For Claude Code, register it for your user account. See [setup for Codex, OpenCode and Antigravity](docs/integrations.md#mcp).

```sh
claude mcp add --scope user cyclops -- cyclops mcp --block-private-networks
```

For clients that accept JSON, this configuration allows public web pages. Use the CLI directly for trusted localhost tests.

```json
{ "mcpServers": { "cyclops": { "command": "cyclops", "args": ["mcp", "--block-private-networks"] } } }
```

| Tool | |
| --- | --- |
| `open` | Opens an address and returns the page as Markdown |
| `read` | Returns it again, as Markdown, text, links, or only what can be clicked and filled in |
| `click`, `type` | Work with what was read, and return what is new on the page |
| `steps` | Runs up to eight known actions in sequence and optionally captures evidence |
| `look` | A picture of the window, one element or the whole page |
| `evidence` | Markdown, a viewport PNG and a PDF from the same tab |
| `run` | A script, for the rest |
| `close` | Closes a page |

**Find an answer on a long page.** Pass `query` to MCP `open` or `read`, or use the CLI on a known URL. Cyclops returns visible passages with source line numbers.

```sh
cyclops fetch https://example.com --query "documentation" --max-bytes 512 --block-private-networks
```

[Use it with MCP or the SDK](docs/integrations.md#find-and-quote-a-passage) · [Ten measured pairs](docs/trials/passages/README.md)

Add `brief: true` to `open`, `read`, `click` or `type` for a short reply. Expand with `read` or focus on one region with `target`. Use `read` with `delta: true` to check what changed since a complete read. See [examples and agent costs](docs/agent-cost.md).

Links, buttons and fields carry a mark in the Markdown, `[Sign in]{e9}`, and `click` takes `e9`. A link to another site also names it, `[Docs](example.org){e10}`, and `as: "links"` gives whole addresses. So an agent neither guesses selectors nor needs a picture to find a button. Nor does it wait: every answer comes when the page has come to rest, and the page's clock runs ahead to its next timer. Several agents can share one server, since every call names its page. A page that nobody has used for five seconds goes to sleep and takes next to no CPU until the next call.

It opens no port. Pages read no files unless `--files DIR` names a folder, and `--profile-dir`, `--block-private-networks` and `--ca-file` work [as with `serve`](#drive-it-with-puppeteer-or-playwright). There is a [skill](skills/cyclops/SKILL.md) that tells an agent when to use which command: copy the folder `skills/cyclops` to where your agent looks for skills, such as `~/.claude/skills`.

### Pictures and PDFs over HTTP

`cyclops api` answers with a picture, a PDF or the text of a page, much like the screenshot services do. It needs version 0.8.0 or newer.

```sh
cyclops api --port 9223                                   # on 127.0.0.1

curl -o page.png 'http://127.0.0.1:9223/take?url=https://example.com&format=png&full_page=true'
curl -o invoice.pdf http://127.0.0.1:9223/take -H 'Content-Type: application/json' \
  -d '{"html": "<h1>Invoice 7</h1>", "format": "pdf"}'
```

| Parameter | |
| --- | --- |
| `url` or `html` | The page |
| `format` | `jpg` (default), `png`, `pdf`, `html` or `markdown` |
| `viewport_width`, `viewport_height` | 16 to 4000, by default 1280 and 1024 |
| `device_scale_factor` | 1 to 3 |
| `full_page` | `true` for the whole page |
| `pdf_paper_format`, `pdf_landscape` | `a0` to `a6`, `letter` (default), `legal` or `tabloid`, and `true` to turn it |
| `pdf_margin`, `pdf_margin_top` and so on | `20mm`, `2cm`, `1in` or pixels, 1 cm by default |
| `pdf_print_background` | `false` leaves out backgrounds |
| `pdf_header_html`, `pdf_footer_html` | HTML for the margins of every sheet. Elements of the class `pageNumber`, `totalPages`, `title`, `date` or `url` get that as their text. Give it a `font-size`, as in Chrome it has almost none |
| `delay`, `timeout` | Seconds to wait before the picture (up to 30), and for everything (up to 90) |
| `access_key` | The key, if there is one. The header `X-Access-Key` works too |

Every request gets a process of its own. `--jobs N` says how many run at once, 4 by default. A picture may have 40 million pixels, a text 20 MB. A page that takes more than 1024 MB of memory is ended, or what `--max-memory` says.

A page can also say itself how it goes on paper, and that goes first: `@page { size: A4; margin: 20mm; @bottom-center { content: counter(page) " / " counter(pages) } }`. The heading and the foot of a table come again on every sheet, and so does what is `position: fixed`. On the command line, `--pdf-options` takes what `Page.printToPDF` takes. To listen anywhere but on your own machine it wants a key, in the environment variable `CYCLOPS_ACCESS_KEY`. Addresses in private networks are refused unless you add `--allow-private-networks`. There is no cache, no queue and no blocking of ads or cookie banners.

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
| `CYCLOPS_PROFILE_KEY=...` | A variable, not an option: seals what is in the profile with this key. [What that means](docs/security.md#logins-on-the-disk) |
| `--cookies session.json` | Goes on with a session of another browser: a `cookies.txt`, or JSON as Playwright writes it |
| `--block-private-networks` | Pages reach the open internet only. For agents that open addresses from strangers |
| `--with-key` | Only who knows the address of the port can connect |
| `--files ./uploads` | Files for pages come only from `./uploads` |
| `--proxy http://name:password@host:3128` | Reaches the web through a proxy, `socks5://` works too. `--no-proxy .company.com,10.0.0.5` names what is reached without |
| `--ca-file company.pem` | Supplies the trust bundle for explicit report transports. Adds trust in normal sessions. |
| `--http3`, `--client-cert FILE --client-key FILE` | [Native HTTPS report reads](docs/integrations.md#native-fetch) with QUIC or mutual TLS, or both |

## Benchmarks

### Which browser finished the job first?

Seven rounds on an Apple M1 Max, 1 Jan 2027, with the newest release of every browser. A script ran the same local tasks in each, without a model, and checked every answer. Times are medians for the whole batch, or for one lookup with its PNG and searchable PDF from the same tab.

<!-- tasks -->
| Task | Cyclops 0.15.0 | Blood Browser | Lightpanda | obscura | moli | Chrome headless shell | Chrome |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Lookup + PNG + PDF | 75.1 ms | 107.1 ms | Outside scope | No searchable text | 144.7 ms | 239.8 ms | 591.1 ms |
| 10 orders | 54.2 ms | 109.3 ms | 64.0 ms | 119.4 ms | 77.3 ms | 326.8 ms | 652.0 ms |
| 25 orders | 92.1 ms | 148.1 ms | 116.1 ms | 260.4 ms | 88.2 ms | 599.0 ms | 1008.5 ms |
| RAM for 10 orders | 54.5 MB | 334.4 MB | 25.2 MB | 54.5 MB | 56.6 MB | 252.0 MB | 447.5 MB |
| RAM for 25 orders | 122.7 MB | 572.9 MB | 34.6 MB | 119.5 MB | 124.8 MB | 565.2 MB | 786.6 MB |
<!-- /tasks -->

Cyclops led on the complete export and at ten orders. **moli led at 25 orders.** Lightpanda used the least memory for both batches. It turns a page into Markdown before it draws, so we left it out of the export. [See individual screenshot and PDF checks, memory and failures](docs/tasks.md).

### What does an AI agent pay per verified task?

DeepSeek V4.1 Flash got a task and one MCP server, with the tools as that server describes them. Twelve tasks on public practice sites, three rounds, 1 Jan 2027. We wrote them after the last change to Cyclops. Prices are list prices plus browser CPU, and failed attempts are paid for too.

<!-- cost -->
| Browser | Verified | Calls per task | Input tokens per task | USD per 1,000, no cache | USD per 1,000, cache as observed |
| --- | ---: | ---: | ---: | ---: | ---: |
| Cyclops | 36/36 | 4.4 | 12,781 | $2.09 | $0.55 |
| Playwright MCP, Chrome | 35/36 | 7.0 | 49,592 | $7.92 (3.8×) | $1.09 (2.0×) |
| obscura | 33/36 | 8.5 | 49,763 | $8.49 (4.1×) | $1.10 (2.0×) |
| moli, Playwright MCP | 33/36 | 8.8 | 62,626 | $10.57 (5.1×) | $1.23 (2.2×) |
| Blood Browser | 32/36 | 9.7 | 66,258 | $11.55 (5.5×) | $1.25 (2.3×) |
| Chrome DevTools MCP | 35/36 | 6.9 | 78,264 | $12.38 (5.9×) | $1.34 (2.4×) |
| Lightpanda | 33/36 | 9.4 | 127,002 | $21.15 (10.1×) | $1.49 (2.7×) |
<!-- /cost -->

**Cyclops cost 74% to 90% less without a prompt cache, and 49% to 63% less with the cache as we observed it.** Its list of tools is 5 KB, the others send 13 to 39 KB with every call, and it needs about half the calls. This is one model and one harness on small tasks. Ten of the 15 failures of the others are one vaguely worded question about Wikipedia. Without it Cyclops is still 68% cheaper than the next browser, or 37% with the cache. [Method, the tasks we tuned on, and where the gap closes](docs/agent-cost.md).

**Starting with a plain-language goal?** [Plan browser actions](docs/integrations.md#plan-actions-from-an-instruction). In a small MiniWoB++ trial Cyclops completed 9/12 tasks and our moli agent completed 5/12. Estimated cost per success was 37.26% lower on the five both finished. [See all results and limitations](docs/trials/miniwob/README.md).

**Already have the data to fill a form?** [Send only field descriptions and key names to the model](docs/integrations.md#fill-a-new-form-from-a-record). Cyclops filled 34 fields on eight new form excerpts with one call per form. [See the comparison and limitations](docs/agent-cost.md#direct-opencode-go-api).

[Inspect all 406 attempts](docs/agent-cost.md) · [Plan three tasks in one API call](docs/integrations.md#direct-api-planning)

<details>
<summary>Startup, memory and install size</summary>

Medians of seven rounds from one session on the same day, and of three for the ten open pages. Peak memory covers the largest process only. Blood Browser starts three times as fast as Cyclops, and Lightpanda holds ten pages in half the memory.

<!-- browser -->
| Measurement | Cyclops 0.15.0 | Blood Browser | Lightpanda | obscura | moli | Chrome headless shell | Chrome |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Start to text | 23.0 ms | 7.0 ms | 24.7 ms | 16.7 ms | 28.1 ms | 212 ms | 516 ms |
| 5,000 elements | 37.6 ms | 15.1 ms | 38.5 ms | 38.6 ms | 82.4 ms | 324 ms | 610 ms |
| Large page text | 71.1 ms | 271 ms | 41.1 ms | 38.0 ms | 809 ms | 322 ms | 617 ms |
| 2,000 rows | 74.8 ms | 74.5 ms | 72.2 ms | 3978 ms | 202 ms | 313 ms | 615 ms |
| JS computation | 39.8 ms | 44.6 ms | 40.0 ms | 31.0 ms | 43.3 ms | 227 ms | 516 ms |
| First CDP reply | 25.8 ms | 10.4 ms | 22.5 ms | 18.8 ms | 30.0 ms | 158 ms | 414 ms |
| Peak RSS, large page | 40.4 MB | 28.2 MB | 39.1 MB | 46.3 MB | 57.5 MB | 109.9 MB | 196.3 MB |
| 10 open pages | 95.4 MB | 232.5 MB | 47.2 MB | 118.5 MB | 93.3 MB | 499.7 MB | 674.0 MB |
| Install size | 52.6 MB | 26.3 MB | 92.6 MB | 143.4 MB | 109.8 MB | 216.4 MB | 791.4 MB |
<!-- /browser -->

[Method, raw results and earlier comparisons](docs/benchmarks.md)

</details>

## What works

- **JavaScript and WebAssembly:** [V8](https://v8.dev/) 15.8. 99.3% of the [test262](https://github.com/tc39/test262) tests that were run pass (44,958 of 45,296, including Temporal. The runner skipped 2,699 tests and `tools/test262.mjs` says why).
- **Pages:** DOM, events, forms, shadow DOM (also the kind written in HTML), custom elements, workers, `fetch`, streams, WebSocket, cookies, storage, IndexedDB, `caches`, and iframes with a world of their own.
- **Forms and editors:** signing in, choosing and sending pictures and videos, and writing in Draft.js, Lexical, ProseMirror, Slate and Quill, with undo, bold, lists, pasting and mentions, as in Chrome.
- **HTML:** 1,875 of 1,973 trees of the [tests that browsers share](https://github.com/web-platform-tests/wpt) come out right.
- **CSS:** selectors, the cascade, variables, `calc()`, counters, blocks, text, flexbox, grid, tables, and positioned boxes, also those that stick.
- **Screenshots:** PNG and JPEG, of the window, the whole page, an element or a clip. Pages of plain shapes differ from Chrome's in less than 0.1% of the pixels. Real sites look alike but not the same.
- **PDF:** with print styles, page breaks, links, and text that can be searched and copied.
- **Canvas:** two-dimensional, with real pixels, and `OffscreenCanvas`.
- **Real sites:** on 20 of 24 public sites it prints at least 97% of the words that Chrome does, among them react.dev, GitHub, MDN, Wikipedia and BBC News. Three of the others answer robots with something else.

## What does not work

- Automatic HTTP/3 negotiation. [Native fetch](docs/integrations.md#native-fetch) supports explicit HTTP/3 and client certificates for same-origin report reads. The [SDK](docs/integrations.md#restricted-report-transports) has separate transport options.
- Full WebGL conformance, hardware acceleration, audio device output and video container playback. The engine supports software shaders, context restoration, WebGL 2 queries, WAV and FLAC decoding, offline PCM mixing, canvas streams and VP8 key and delta frames.
- Some of animation: `composite: "add"`, scroll timelines, animated custom properties, `reverse()` and `playbackRate` of a CSS animation, and the values of `::before` and `::after` on the way. The command line, `cyclops api` and MCP show finite animations at their end on purpose; `cyclops serve` shows the moment.
- A picture that no script listens to or asks about is not fetched until a screenshot or a script needs it. A script that asks for its size after the page has loaded stands still until it is there, for 3 s per page at most. After that it gets a guess at first, and so does a handler that MCP or `--eval` has started.
- AVIF animation beyond the initial independent frame. Text inside rasterized images, including external SVG files, is not selectable in PDFs. A PDF carries the fonts it uses, but a sheet with emoji, or with an effect such as a filter, is a picture with searchable text under it. `--pdf-options '{"vector":false}'` makes every sheet such a picture.
- Some Temporal edge cases. V8 now uses its native calendar and zone provider. Test262 runs the Temporal suite, including non-ISO calendars.
- Text needs the usual fonts on the machine. On Linux install `fonts-liberation`, `fonts-dejavu` and, for emoji, `fonts-noto-color-emoji`; without any, bars stand where the text is.
- "Sign in with Google" has not been tried to the end. Its script loads.
- Sites behind a bot check, such as Cloudflare's. You get the check instead of the page. Cyclops names itself in its `User-Agent` and does not hide that it is automated, and will not.
- Very large sites are slow. In three runs on an Apple silicon Mac, cnn.com took 10 seconds to open and 8 to 15 more for the first picture.
- Some of `dir="rtl"`. Hebrew and Arabic pages are laid out from the right, with mixed lines in the right order and Arabic letters joined. What hangs over the left edge of the page itself cannot be scrolled to, the arrow keys move through the letters as they are typed, and scripts such as Syriac or N'Ko are not joined.

[docs/roadmap.md](docs/roadmap.md) says what comes next. A page that comes out wrong for you moves up: [send its address](https://github.com/jimnguyendev/cyclops/issues/new).

## Security

[Report a vulnerability](SECURITY.md) without disclosing sensitive details in public.

`fetch`, `serve` and `mcp` give up what they do not need before the first page is loaded: Seatbelt on macOS, Landlock and seccomp on Linux. Pages of different sites are kept apart as in other browsers. Three limits matter most:

- All tabs share one process, so a hole in V8 reaches every tab and the profile.
- Nobody has audited the TLS code.
- Whoever reaches the DevTools port leads the browser. It listens on 127.0.0.1 only, and `--with-key` keeps other programs of the machine out.

[docs/security.md](docs/security.md) has the whole list, and what to switch on for pages from strangers.

## Inside

Cyclops implements HTML parsing, the DOM, CSS, layout, painting, HTTP, WebSocket and DevTools in this repository. Blood provides the language and TLS 1.3 packages. A C bridge connects V8, which runs the page scripts and the JavaScript implementations of web APIs.

Up to version 0.6.0 the JavaScript engine was written from scratch too, with a compiler to machine code. It is still there to read, in the tag [`v0.6.0`](https://github.com/jimnguyendev/cyclops/tree/v0.6.0/src/js). [The story](https://jimnguyendev.github.io/cyclops/blog.html) tells why it had to go.

The [roadmap](docs/roadmap.md) tracks the goal of lowering the cost per verified task. [A tour](docs/tour.md) follows a page from its address to its pixels, with something to try at every stop. [CONTRIBUTING.md](CONTRIBUTING.md) has the build, the modules and the tests.

## License

[MIT](LICENSE). The programs also contain V8 and its libraries, whose licenses are in [LICENSES-V8](LICENSES-V8). See [LICENSES-NATIVE](LICENSES-NATIVE) for libvpx and Rust Temporal dependencies and [LICENSES-BLOOD-BROWSER](LICENSES-BLOOD-BROWSER) for adapted Blood Browser code. Not affiliated with Marvel or Disney.
