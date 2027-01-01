# Benchmarks

Start with [cost per verified task](agent-cost.md) for the model pilot or [browser tasks](tasks.md) for concurrent orders, screenshot and PDF quality.

## Seven browsers on 1 Jan 2027 (Cyclops 0.15.0)

Cyclops against [Blood Browser](https://github.com/context-dot-dev/blood-browser), [Lightpanda](https://github.com/lightpanda-io/browser), [obscura](https://github.com/h4ckf0r0day/obscura), [moli](https://github.com/lexmount/moli) and headless Chrome, both the full one and the smaller [headless shell](https://developer.chrome.com/blog/chrome-headless-shell) that Puppeteer and Playwright download.

All were measured in one run with 7 rounds and no other builds or tests on the machine. The load average was between 2.1 and 5.9 on 10 cores, most of it from the browsers themselves. The fastest run is in parentheses. Treat differences of a few milliseconds as noise. The [raw data](trials/browser.json) has every sample. The [comparison of 28 Dec 2026](https://github.com/jimnguyendev/cyclops/blob/v0.15.0/docs/benchmarks.md) measured Cyclops 0.11.0.

If you work on one of these browsers and know a faster way to ask it for the same thing, please open an issue. An earlier version of this page had Blood Browser at 272 ms on the large page, because it asked for `text`, which needs a layout, while Cyclops was asked for a value. That was not a fair comparison. Now each answers in its fastest way, and the text of the large page has a row of its own.

## Running it

```sh
tools/dev.sh release                                 # prints the path of the binary
node tools/bench.mjs --ours PATH_TO_BINARY           # 7 runs per cell
node tools/bench.mjs --ours PATH_TO_BINARY --full    # 21 runs per cell
```

Other options: `--obscura PATH`, `--moli PATH`, `--lightpanda PATH`, `--blood-browser PATH`, `--headless-shell PATH`, `--chrome PATH`, `--runs N`, `--only cyclops,moli`, `--out DIR`, and `--serve-pages PORT` to try a browser on the test pages by hand. `CYCLOPS_BIN`, `OBSCURA_BIN`, `MOLI_BIN`, `LIGHTPANDA_BIN`, `BLOOD_BROWSER_BIN`, `HEADLESS_SHELL_BIN` and `CHROME_BIN` work too. The result goes to `bench.json` and `bench.md` in `--out` (by default `cyclops-bench` in the temporary directory). It needs macOS and Node 22 or newer, and no packages. The default run takes about 6 minutes. To update the tables of the README and the home page, copy `bench.json` to `docs/trials/browser.json`, pack the [task runs](tasks.md#reproduce) with `tools/keep-tasks.mjs` and run `node tools/publish-benchmarks.mjs`. It refuses tables that mix versions or leave out the current release.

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
- Memory rows and Chrome's sampled rows have 3 runs here, and 7 with `--full`. Everything else has 7 here, and 21 with `--full`.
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

Apple M1 Max, 10 cores, 32 GB, macOS 27.3.1 (arm64), Node 26.15.1.

Cyclops 0.15.0, Blood Browser 0.1.14, Lightpanda 1.0.11, obscura 0.3.0, moli 1.1.39, Chrome headless shell 159.0.8154.112, Google Chrome 159.0.8154.113. All were the newest releases on that day.

## Results

Median (minimum). Sizes in MB of 1,000,000 bytes. All seven answered every page correctly in every run.

#### Size (MB)

| | Cyclops | Blood Browser | Lightpanda | obscura | moli | Chrome headless shell | Chrome |
|---|---:|---:|---:|---:|---:|---:|---:|
| main binary | 52.6 | 26.3 | 92.6 | 73.6 | 109.7 | 180.2 | 540.4 |
| whole install | 52.6 | 26.3 | 92.6 | 143.4 | 109.8 | 216.4 | 791.4 |

#### Wall time (ms)

| | Cyclops | Blood Browser | Lightpanda | obscura | moli | Chrome headless shell | Chrome |
|---|---:|---:|---:|---:|---:|---:|---:|
| cold start to text of the small page | 23.0 (21.9) | 7.0 (6.7) | 24.7 (22.8) | 16.7 (15.7) | 28.1 (26.0) | 212 (205) | 516 (500) |
| text of the large page | 71.1 (68.6) | 271 (267) | 41.1 (40.2) | 38.0 (37.6) | 809 (797) | 322 (316) | 617 (589) |
| small static page | 21.5 (20.0) | 6.7 (6.5) | 23.8 (22.9) | 16.1 (15.0) | 28.5 (27.4) | 211 (202) | 518 (500) |
| large page (5,000 elements, CSS) | 37.6 (35.0) | 15.1 (14.8) | 38.5 (38.1) | 38.6 (36.4) | 82.4 (82.1) | 324 (315) | 610 (582) |
| client-rendered app (2,000 rows) | 74.8 (67.5) | 74.5 (67.4) | 72.2 (69.4) | 3978 (3973) | 202 (196) | 313 (310) | 615 (594) |
| JavaScript compute loops | 39.8 (37.4) | 44.6 (44.1) | 40.0 (37.9) | 31.0 (30.6) | 43.3 (42.5) | 227 (215) | 516 (497) |
| `serve` to first page evaluated over CDP | 25.8 (24.8) | 10.4 (9.7) | 22.5 (20.8) | 18.8 (18.2) | 30.0 (29.0) | 158 (155) | 414 (401) |

#### CPU time, user + system (ms, 10 ms steps)

| | Cyclops | Blood Browser | Lightpanda | obscura | moli | Chrome headless shell | Chrome |
|---|---:|---:|---:|---:|---:|---:|---:|
| cold start to text of the small page | 10 (10) | 0 (0) | 10 (10) | 0 (0) | 20 (10) | 290 (280) | 1410 (1330) |
| text of the large page | 80 (70) | 260 (250) | 20 (20) | 40 (40) | 790 (780) | 420 (420) | 1650 (1620) |
| small static page | 10 (10) | 0 (0) | 10 (10) | 0 (0) | 20 (20) | 290 (290) | 1410 (1350) |
| large page (5,000 elements, CSS) | 30 (30) | 0 (0) | 20 (20) | 40 (40) | 70 (70) | 420 (420) | 1640 (1610) |
| client-rendered app (2,000 rows) | 70 (60) | 60 (50) | 50 (40) | 3990 (3980) | 180 (180) | 410 (410) | 1640 (1630) |
| JavaScript compute loops | 30 (30) | 30 (30) | 20 (20) | 20 (20) | 30 (30) | 310 (300) | 1390 (1340) |

#### Peak resident memory of the largest process (MB)

| | Cyclops | Blood Browser | Lightpanda | obscura | moli | Chrome headless shell | Chrome |
|---|---:|---:|---:|---:|---:|---:|---:|
| cold start to text of the small page | 26.1 (26.0) | 15.1 (15.0) | 34.7 (34.6) | 24.8 (24.7) | 35.7 (35.7) | 79.0 (79.0) | 189.1 (188.0) |
| text of the large page | 53.7 (53.6) | 35.7 (35.5) | 41.5 (41.3) | 46.3 (46.1) | 69.5 (69.5) | 109.9 (106.7) | 198.0 (196.0) |
| small static page | 25.0 (24.9) | 13.4 (13.4) | 34.3 (34.2) | 24.8 (24.8) | 40.6 (40.6) | 79.0 (79.0) | 189.3 (188.1) |
| large page (5,000 elements, CSS) | 40.4 (40.2) | 28.2 (27.9) | 39.1 (38.9) | 46.3 (46.2) | 57.5 (57.4) | 109.9 (106.6) | 196.3 (195.8) |
| client-rendered app (2,000 rows) | 50.8 (50.7) | 32.2 (31.9) | 48.0 (47.8) | 53.2 (53.1) | 58.1 (58.0) | 140.3 (140.2) | 194.4 (194.3) |
| JavaScript compute loops | 46.4 (46.3) | 30.3 (30.2) | 52.1 (51.9) | 43.9 (43.8) | 56.9 (56.8) | 90.4 (90.3) | 189.0 (187.9) |

#### Headless Chrome, all processes (sampled)

| | Chrome headless shell | Chrome |
|---|---:|---:|
| cold start | 277.2 MB resident, 260 ms CPU | 655.2 MB resident, 1310 ms CPU |
| text of the large page | 345.7 MB resident, 410 ms CPU | 945.5 MB resident, 1610 ms CPU |
| small static page | 284.4 MB resident, 260 ms CPU | 725.5 MB resident, 1350 ms CPU |
| large page (5,000 elements, CSS) | 346.1 MB resident, 410 ms CPU | 952.5 MB resident, 1600 ms CPU |
| client-rendered app (2,000 rows) | 345.8 MB resident, 370 ms CPU | 949.8 MB resident, 1580 ms CPU |
| JavaScript compute loops | 275.5 MB resident, 260 ms CPU | 672.0 MB resident, 1330 ms CPU |

#### Memory of `serve` with the large page open (MB, all processes)

| | Cyclops | Blood Browser | Lightpanda | obscura | moli | Chrome headless shell | Chrome |
|---|---:|---:|---:|---:|---:|---:|---:|
| 1 page, physical footprint | 15.7 (15.7) | 29.0 (28.0) | 23.1 (22.0) | 27.3 (27.3) | 17.8 (17.8) | 89.2 (89.2) | not read \* |
| 10 pages, physical footprint | 95.4 (94.4) | 232.5 (231.4) | 47.2 (47.2) | 118.5 (118.5) | 93.3 (93.3) | 499.7 (499.7) | 674.0 (674.0) |
| 1 page, sum of resident sizes | 42.4 (41.9) | 60.8 (60.5) | 40.7 (40.5) | 50.9 (50.7) | 64.8 (64.8) | 329.4 (326.2) | 940.1 (939.5) |
| 10 pages, sum of resident sizes | 127.3 (125.9) | 406.7 (406.4) | 65.8 (65.7) | 135.3 (135.0) | 139.7 (139.6) | 1334.2 (1321.1) | 2045.5 (2044.0) |
| processes with 10 pages | 1 | 12 | 1 | 1 | 1 | 14 | 20 |

\* The footprint of Chrome with one page could not be read in any of the three runs.

All seven fetched the style sheet, the script and the JSON. Chrome also asked for a favicon.

## Where Cyclops loses

[Blood Browser](https://github.com/context-dot-dev/blood-browser) is written in Blood as well, with a JavaScript engine of its own instead of V8. It starts three times as fast (7 ms against 23), has the large page ready in 15 ms where Cyclops takes 38, and its program is half the size. Lightpanda holds ten large pages in 47 MB, Cyclops in 95, moli in 93. obscura starts about 6 ms sooner and is faster at computing, 31 ms against 40.

The text of the large page takes Cyclops 71 ms, obscura 38 and Lightpanda 41. Cyclops lays the page out first, to leave out what cannot be seen. Blood Browser needs 271 ms for it.

Cyclops spends 4 ms of its start on the sandbox, and `--no-sandbox` leaves that out.

## Where it does well

The app: 75 ms, about the same as Lightpanda (72) and Blood Browser (75). JavaScript that computes takes 40 ms, as in Lightpanda, and 45 in Blood Browser. Ten large pages take 95 MB in one process, against 119 MB for obscura and 233 MB for Blood Browser, which gives every page a process. Except for Blood Browser's, the other installs are at least 1.7 times as large.

Against Chrome's headless shell it starts nine times as fast and holds ten large pages in a fifth of the memory. Full Chrome takes more than twice as long as the shell to start.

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
