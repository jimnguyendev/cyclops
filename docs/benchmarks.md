# Benchmarks

Start with [cost per verified task](agent-cost.md) for the model pilot or [browser tasks](tasks.md) for concurrent orders, screenshot and PDF quality.

## Cyclops 0.13.0 on 29 Dec 2026

Three rounds on the macOS arm64 release, Apple M1 Max, macOS 27.3.1, Node 26.15.1. Load average ranged from 14.2 to 15.3 on ten cores. **Provisional** results for this binary only. All page checks passed. One of three single-page footprint readings was missing. All three ten-page readings were available.

<!-- latest -->
| Measurement | Median | Minimum |
| --- | ---: | ---: |
| Start to text | 29.3 ms | 24.5 ms |
| 5,000 elements | 65.7 ms | 36.3 ms |
| Large page text | 87.7 ms | 78.8 ms |
| 2,000 rows | 94.1 ms | 73.1 ms |
| JS computation | 52.0 ms | 40.5 ms |
| First CDP reply | 46.2 ms | 26.9 ms |
| Peak RSS, large page | 39.5 MB | 35.5 MB |
| 10 open pages | 93.3 MB | 93.3 MB |
| Install size | 50.7 MB |  |
<!-- /latest -->

The [raw data](trials/browser.json) includes individual samples and CPU time. Reproduce with `node tools/bench.mjs --ours ./cyclops --runs 3 --only cyclops --out /tmp/cyclops-light`. The release binary has SHA-256 `59844546ccfe0025282fc2fdfb5de6301cce5f1c16b1d7e4caaa9155a398ff43`.

The README and home page use medians for both dates. The older figures for other browsers provide context only. To update those tables after recording a new sample, check the dates, versions and caveats, then run `node tools/publish-benchmarks.mjs`. Use `--check` to verify without writing.

## Archived comparison on 28 Dec 2026 (Cyclops 0.11.0)

Cyclops against [Blood Browser](https://github.com/context-dot-dev/blood-browser), [Lightpanda](https://github.com/lightpanda-io/browser), [obscura](https://github.com/h4ckf0r0day/obscura), [moli](https://github.com/lexmount/moli) and headless Chrome, both the full one and the smaller [headless shell](https://developer.chrome.com/blog/chrome-headless-shell) that Puppeteer and Playwright download.

All were measured in one run on 2026-12-28, with 21 rounds. It was a desktop in use, on 10 cores with a load average between 8 and 12, so a median may have caught a busy moment. The fastest run is in parentheses. Treat differences of a few milliseconds as noise.

If you work on one of these browsers and know a faster way to ask it for the same thing, please open an issue. An earlier version of this page had Blood Browser at 272 ms on the large page, because it asked for `text`, which needs a layout, while Cyclops was asked for a value. That was not a fair comparison. Now each answers in its fastest way, and the text of the large page has a row of its own.

## Running it

```sh
tools/dev.sh release                                 # prints the path of the binary
node tools/bench.mjs --ours PATH_TO_BINARY           # 7 runs per cell
node tools/bench.mjs --ours PATH_TO_BINARY --full    # 21 runs per cell
```

Other options: `--obscura PATH`, `--moli PATH`, `--lightpanda PATH`, `--blood-browser PATH`, `--headless-shell PATH`, `--chrome PATH`, `--runs N`, `--only cyclops,moli`, `--out DIR`, and `--serve-pages PORT` to try a browser on the test pages by hand. `CYCLOPS_BIN`, `OBSCURA_BIN`, `MOLI_BIN`, `LIGHTPANDA_BIN`, `BLOOD_BROWSER_BIN`, `HEADLESS_SHELL_BIN` and `CHROME_BIN` work too. The result goes to `bench.json` and `bench.md` in `--out` (by default `cyclops-bench` in the temporary directory). It needs macOS and Node 22 or newer, and no packages. The default run takes about 3 minutes.

The other binaries are the macOS arm64 programs from their GitHub release pages. By default the script looks in `/tmp/bench/obscura/` and `/tmp/bench/moli/*/`.

## Method

The script serves four pages from a local HTTP server, so the network does not matter:

| Page | What it is |
|---|---|
| small static | a heading, a paragraph, ten links |
| large | 5,000 elements, about 300 KB of HTML, a 100 KB style sheet, a short script that reads every cell |
| client-rendered app | a small hand-written framework: `fetch()` of 2,000 rows as JSON, render, update a third of the rows, reverse the order, with timers and promises |
| compute | string building, sorting, object allocation, recursion |

Each page ends with an answer that the script also works out in Node. A run with a wrong or missing answer counts as failed and is left out of the timings.

- One measured process runs at a time. Browsers take turns, and the order rotates each round. One untimed round warms the file cache.
- Each run gets a fresh empty directory as its home, and as profile or storage directory where the browser takes one.
- Wall time is taken in Node around the process. CPU time and peak resident memory come from `/usr/bin/time -l`. CPU time has a resolution of 10 ms, so `0` means under 10 ms.
- `/usr/bin/time` reports the memory of the largest single process. Chrome uses several, so it also gets separate untimed runs in which the whole process tree is sampled about every 20 ms. Sampling can miss short peaks.
- CDP figures use a plain WebSocket client. The serve time runs from starting the process until the small page returns its answer.
- Memory with pages open is read 300 ms after the last page finishes, with `footprint` (physical footprint) and `ps` (resident size). A sum of resident sizes counts shared memory once per process, which inflates Chrome's figure. Use the footprint rows to compare.
- macOS leaves memory out of the footprint that a program gave back and then used again without saying so, until the system compresses it. V8 does that at times. So the table was checked against the pages that are really in use (`dirty` in `tools/blocks.py`): 85 MB for Cyclops, 87 MB for moli and 117 MB for obscura with ten pages, in a build of 2026-12-25.
- Memory rows and Chrome's sampled rows have 7 runs here, and 3 without `--full`. Everything else has 21 here, and 7 without.
- The pages are ours, and Cyclops was made faster with their help, above all on the app and on the text of the large page. As far as we know the others were not. Pages of your own say more.

### Commands and waiting

| | text of a page | answer of a page |
|---|---|---|
| Cyclops | `fetch URL --text` | `fetch URL --wait 10000 --eval` |
| obscura | `fetch URL --dump text` | `fetch URL --eval` |
| moli | `fetch URL --dump markdown` | `fetch URL --eval` |
| Lightpanda | `fetch --dump markdown URL` | `fetch --dump html URL` |
| Blood Browser | `text URL` | `html URL` |
| Chrome headless shell | `--dump-dom` | the same |
| Chrome | `--headless=new --dump-dom` | the same |

The default wait of Cyclops, obscura and moli ends before the app page has finished. Each got its own way to wait on that page: Cyclops `--wait 10000` (the page clock skips idle time), obscura `--selector '#done:not(:empty)' --dump text` (with `--selector` it ignores `--eval`), moli `--wait idle`, Lightpanda `--wait-selector '#done:not(:empty)'`, Blood Browser `--wait-for '#done:not(:empty)'`, Chrome `--virtual-time-budget=10000`. obscura also needs `--allow-private-network` to load from localhost. Lightpanda leaves style sheets out unless told otherwise, so it gets `--load-resources stylesheet`, and its telemetry is switched off. Blood Browser has an `eval` too, but it takes about 120 ms and 400 MB more than its other commands, so the answer is read from the HTML.

So the outputs are not identical: moli has no text dump, and Chrome's command line returns HTML. The browsers may also treat timer delays differently; the delays on these pages are a few milliseconds.

## Machine and versions

Apple M1 Max, 10 cores, 32 GB, macOS 27.2.1 (arm64), Node 26.15.1.

Cyclops 0.11.0, Blood Browser 0.1.12, Lightpanda 1.0.11, obscura 0.3.0, moli 1.1.37, Chrome headless shell 159.0.8154.112, Google Chrome 159.0.8154.113. All were the newest releases on that day.

## Results

Median (minimum). Sizes in MB of 1,000,000 bytes. All seven answered every page correctly in every run.

#### Size (MB)

| | Cyclops | Blood Browser | Lightpanda | obscura | moli | Chrome headless shell | Chrome |
|---|---:|---:|---:|---:|---:|---:|---:|
| main binary | 50.9 | 25.7 | 92.6 | 73.6 | 107.0 | 180.2 | 540.4 |
| whole install | 50.9 | 25.7 | 92.6 | 143.4 | 107.0 | 216.4 | 791.4 |

#### Wall time (ms)

| | Cyclops | Blood Browser | Lightpanda | obscura | moli | Chrome headless shell | Chrome |
|---|---:|---:|---:|---:|---:|---:|---:|
| cold start to text of the small page | 25.0 (23.4) | 16.1 (6.8) | 42.2 (24.6) | 21.2 (16.0) | 38.3 (26.0) | 238 (205) | 559 (518) |
| text of the large page | 72.9 (70.4) | 275 (268) | 59.8 (40.9) | 41.8 (38.2) | 843 (830) | 338 (324) | 651 (616) |
| small static page | 22.5 (21.4) | 7.5 (6.5) | 25.5 (23.5) | 18.1 (16.0) | 32.5 (27.8) | 240 (212) | 558 (520) |
| large page (5,000 elements, CSS) | 38.1 (37.1) | 17.8 (15.7) | 43.6 (39.7) | 41.3 (37.3) | 90.8 (85.9) | 361 (317) | 652 (609) |
| client-rendered app (2,000 rows) | 73.3 (70.6) | 74.4 (69.6) | 81.8 (70.7) | 4075 (3986) | 283 (264) | 336 (316) | 662 (632) |
| JavaScript compute loops | 41.0 (38.8) | 65.2 (58.1) | 49.0 (38.9) | 34.0 (31.1) | 49.3 (44.0) | 239 (219) | 577 (530) |
| `serve` to first page evaluated over CDP | 27.2 (25.7) | 11.5 (9.7) | 25.0 (22.2) | 19.9 (19.0) | 34.3 (30.1) | 167 (155) | 455 (414) |

#### CPU time, user + system (ms, 10 ms steps)

| | Cyclops | Blood Browser | Lightpanda | obscura | moli | Chrome headless shell | Chrome |
|---|---:|---:|---:|---:|---:|---:|---:|
| cold start to text of the small page | 10 (10) | 0 (0) | 20 (10) | 0 (0) | 20 (0) | 310 (290) | 1420 (1260) |
| text of the large page | 80 (70) | 260 (250) | 30 (20) | 40 (40) | 820 (810) | 430 (420) | 1640 (1600) |
| small static page | 10 (10) | 0 (0) | 10 (10) | 0 (0) | 20 (20) | 310 (290) | 1410 (1310) |
| large page (5,000 elements, CSS) | 30 (30) | 0 (0) | 20 (20) | 40 (40) | 70 (70) | 450 (420) | 1650 (1620) |
| client-rendered app (2,000 rows) | 80 (60) | 60 (60) | 60 (50) | 4070 (4000) | 260 (240) | 430 (410) | 1640 (1600) |
| JavaScript compute loops | 30 (30) | 50 (50) | 40 (20) | 20 (20) | 40 (30) | 320 (310) | 1420 (1330) |

#### Peak resident memory of the largest process (MB)

| | Cyclops | Blood Browser | Lightpanda | obscura | moli | Chrome headless shell | Chrome |
|---|---:|---:|---:|---:|---:|---:|---:|
| cold start to text of the small page | 26.1 (25.6) | 15.0 (14.9) | 25.9 (25.8) | 26.5 (26.5) | 37.3 (37.2) | 89.4 (89.2) | 201.2 (199.3) |
| text of the large page | 53.7 (53.1) | 35.6 (34.7) | 32.7 (32.4) | 48.3 (47.8) | 70.0 (66.2) | 117.6 (114.4) | 208.0 (207.4) |
| small static page | 24.9 (24.5) | 13.3 (13.3) | 25.5 (25.4) | 26.6 (26.5) | 42.1 (42.0) | 89.4 (89.3) | 200.9 (199.5) |
| large page (5,000 elements, CSS) | 40.4 (40.0) | 28.0 (27.5) | 30.3 (30.1) | 48.2 (47.8) | 58.6 (56.7) | 117.7 (114.3) | 208.1 (207.7) |
| client-rendered app (2,000 rows) | 50.8 (50.3) | 31.8 (31.6) | 39.3 (38.9) | 55.3 (55.1) | 60.0 (59.7) | 148.1 (148.0) | 206.3 (205.8) |
| JavaScript compute loops | 46.4 (46.3) | 31.3 (30.5) | 43.3 (42.9) | 45.8 (45.6) | 58.7 (58.5) | 98.1 (92.3) | 201.0 (199.1) |

#### Headless Chrome, all processes (sampled)

| | Chrome headless shell | Chrome |
|---|---:|---:|
| cold start | 327.1 MB resident, 270 ms CPU | 754.5 MB resident, 1350 ms CPU |
| text of the large page | 351.1 MB resident, 420 ms CPU | 1020.7 MB resident, 1610 ms CPU |
| small static page | 300.7 MB resident, 260 ms CPU | 742.0 MB resident, 1310 ms CPU |
| large page (5,000 elements, CSS) | 351.0 MB resident, 400 ms CPU | 1017.0 MB resident, 1590 ms CPU |
| client-rendered app (2,000 rows) | 384.9 MB resident, 390 ms CPU | 1061.0 MB resident, 1590 ms CPU |
| JavaScript compute loops | 324.8 MB resident, 260 ms CPU | 716.0 MB resident, 1290 ms CPU |

#### Memory of `serve` with the large page open (MB, all processes)

| | Cyclops | Blood Browser | Lightpanda | obscura | moli | Chrome headless shell | Chrome |
|---|---:|---:|---:|---:|---:|---:|---:|
| 1 page, physical footprint | 15.7 (15.7) | 28.2 (28.1) | 13.6 (13.6) | 28.3 (27.3) | 16.8 (16.8) | 90.4 (90.4) | 278.9 (278.4) \* |
| 10 pages, physical footprint | 93.3 (92.3) | 231.8 (227.5) | 37.7 (37.7) | 119.5 (119.5) | 89.1 (88.1) | 501.9 (500.9) | 664.7 (658.3) |
| 1 page, sum of resident sizes | 41.8 (37.6) | 60.3 (59.6) | 31.8 (31.7) | 52.7 (52.2) | 62.1 (61.3) | 365.6 (365.1) | 1025.1 (1023.3) |
| 10 pages, sum of resident sizes | 124.6 (122.7) | 404.8 (389.0) | 57.2 (50.2) | 138.1 (137.3) | 137.3 (136.4) | 1437.8 (1433.6) | 2195.6 (2177.6) |
| processes with 10 pages | 1 | 12 | 1 | 1 | 1 | 14 | 20 |

\* From 2026-12-24; this one measurement of Chrome has failed since.

All seven fetched the style sheet, the script and the JSON. Chrome also asked for a favicon.

## Where Cyclops loses

[Blood Browser](https://github.com/context-dot-dev/blood-browser) is written in Blood as well, with a JavaScript engine of its own instead of V8. It starts more than three times as fast (7 ms against 23), has the large page ready in 16 ms where Cyclops takes 37, and its program is half the size. Lightpanda holds ten large pages in 38 MB, Cyclops in 93, moli in 89. obscura starts about 7 ms sooner and is faster at computing, 31 ms against 39.

The text of the large page takes Cyclops 70 ms, obscura 38 and Lightpanda 41. It was 99 ms before 0.11.0. Cyclops lays the page out first, to leave out what cannot be seen. Blood Browser needs 268 ms for it.

Cyclops spends 4 ms of its start on the sandbox, and `--no-sandbox` leaves that out.

## Where it does well

The app: 71 ms, the same as Lightpanda and Blood Browser. JavaScript that computes runs faster than in Blood Browser. Ten large pages take 93 MB in one process, against 120 MB for obscura and 232 MB for Blood Browser, which gives every page a process. Except for Blood Browser's, the other installs are at least 1.8 times as large.

Against Chrome's headless shell it starts nine times as fast and holds ten large pages in a fifth of the memory. Full Chrome takes twice as long as the shell to start.

Cyclops paints pages the way they look, and so does Blood Browser: react.dev, svelte.dev, a page of Wikipedia and one of GitHub came out like Chrome's in both. Lightpanda's pictures have the text in its place but no colors or images; those of obscura and moli were not compared.

## Before and after V8

Version 0.6.0 had a JavaScript engine of its own. `tools/gauge.mjs` on the last build with it, a little newer than 0.6.0, and on 0.7.0, median of 3:

| | own engine | V8 |
|---|---:|---:|
| opening nextjs.org/docs, time of the processor | 1,630 ms | 1,060 ms |
| the same page, most memory | 169 MB | 150 MB |
| the same page, quiet | 102 MB | 59 MB |
| four photos packed by workers | 216 ms | 136 ms |
| the page with the photos, quiet | 111 MB | 139 MB, 49 MB since large buffers sleep in files |
| calls of small functions | 20 ms | 9 ms |
| making objects | 37 ms | 4 ms |
| building strings | 58 ms | 3 ms |
| `map`, `filter` and sorting | 119 ms | 37 ms |

What it costs: the program has 49.5 MB instead of 9.4, starts 6 ms later, and a small page takes 20 MB instead of 15.

## Real sites

Each page was loaded once with `cyclops fetch URL --text` and compared with the text Chrome shows. The share is the part of Chrome's different words that Cyclops printed too. Time includes the network, so read it only as an order of magnitude.

| Site | Words found | Time |
|---|---:|---:|
| react.dev, en.wikipedia.org, docs.python.org, developer.mozilla.org, lobste.rs, rust-lang.org, go.dev, quotes.toscrape.com/js, todomvc.com (React), vite.dev, github.com (a repository), tailwindcss.com, svelte.dev, angular.dev, preactjs.com, bbc.com/news | 100% | 0.8 to 6.4 s |
| vuejs.org, nextjs.org/docs | 99% | 1.1 to 2.4 s |
| excalidraw.com | 98% | 1.0 s |
| blood-lang.org | 97% | 5.4 s |
| vnexpress.net | 58 to 96% | 8 to 20 s |
| npmjs.com | 30% | bot check |
| news.ycombinator.com | 21% | too many requests that day |
| stackoverflow.com | 0% | bot check |

Words say nothing about looks or about whether every button works. Sites change, so the table will age.
