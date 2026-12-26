# Benchmarks

Cyclops against [Blood Browser](https://github.com/context-dot-dev/blood-browser), [Lightpanda](https://github.com/lightpanda-io/browser), [obscura](https://github.com/h4ckf0r0day/obscura), [moli](https://github.com/lexmount/moli) and headless Chrome, both the full one and the smaller [headless shell](https://developer.chrome.com/blog/chrome-headless-shell) that Puppeteer and Playwright download.

All were measured in one run on 2026-12-26, with 21 rounds. It was a desktop in use, on 10 cores with a load average between 4 and 9, so a median may have caught a busy moment. The fastest run is in parentheses, and the short tables in the README and on the site use that one, for every browser. Treat differences of a few milliseconds as noise.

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

Cyclops 49cdb9b (shortly before 0.7.3), Blood Browser 0.1.1, Lightpanda 1.0.11, obscura 0.2.9, moli 1.1.36, Chrome headless shell 159.0.8154.112, Google Chrome 159.0.8154.113. All were the newest releases on that day.

## Results

Median (minimum). Sizes in MB of 1,000,000 bytes. All seven answered every page correctly in every run.

#### Size (MB)

| | Cyclops | Blood Browser | Lightpanda | obscura | moli | Chrome headless shell | Chrome |
|---|---:|---:|---:|---:|---:|---:|---:|
| main binary | 50.5 | 24.8 | 92.6 | 73.3 | 106.3 | 180.2 | 540.4 |
| whole install | 50.5 | 24.8 | 92.6 | 142.8 | 106.4 | 216.4 | 791.4 |

#### Wall time (ms)

| | Cyclops | Blood Browser | Lightpanda | obscura | moli | Chrome headless shell | Chrome |
|---|---:|---:|---:|---:|---:|---:|---:|
| cold start to text of the small page | 24.5 (23.3) | 8.4 (6.9) | 27.4 (23.4) | 17.7 (17.0) | 29.2 (25.6) | 223 (206) | 544 (520) |
| text of the large page | 104 (99.4) | 264 (261) | 42.2 (39.9) | 41.7 (39.4) | 814 (804) | 333 (315) | 636 (609) |
| small static page | 21.8 (20.9) | 7.8 (6.2) | 26.2 (23.1) | 17.6 (16.7) | 29.6 (27.6) | 222 (203) | 542 (516) |
| large page (5,000 elements, CSS) | 37.5 (36.0) | 15.8 (14.9) | 42.2 (39.1) | 41.0 (39.2) | 90.4 (86.3) | 331 (319) | 640 (616) |
| client-rendered app (2,000 rows) | 72.2 (69.7) | 86.0 (79.7) | 74.4 (71.2) | 2383 (2323) | 287 (274) | 330 (319) | 633 (600) |
| JavaScript compute loops | 39.6 (37.5) | 60.1 (57.4) | 45.5 (39.7) | 55.2 (34.2) | 50.3 (42.3) | 225 (218) | 542 (521) |
| `serve` to first page evaluated over CDP | 25.8 (24.9) | 10.2 (9.5) | 24.2 (22.6) | 20.5 (19.5) | 31.2 (29.2) | 162 (157) | 437 (408) |

#### CPU time, user + system (ms, 10 ms steps)

| | Cyclops | Blood Browser | Lightpanda | obscura | moli | Chrome headless shell | Chrome |
|---|---:|---:|---:|---:|---:|---:|---:|
| cold start to text of the small page | 10 (10) | 0 (0) | 10 (10) | 0 (0) | 10 (0) | 310 (290) | 1420 (1310) |
| text of the large page | 110 (100) | 250 (250) | 20 (20) | 40 (40) | 790 (790) | 440 (420) | 1650 (1620) |
| small static page | 10 (10) | 0 (0) | 10 (10) | 0 (0) | 20 (20) | 300 (290) | 1420 (1320) |
| large page (5,000 elements, CSS) | 30 (30) | 0 (0) | 20 (20) | 40 (40) | 70 (70) | 440 (420) | 1660 (1620) |
| client-rendered app (2,000 rows) | 80 (60) | 70 (70) | 60 (40) | 2390 (2330) | 270 (250) | 430 (410) | 1650 (1620) |
| JavaScript compute loops | 30 (30) | 50 (50) | 40 (20) | 40 (20) | 40 (30) | 320 (310) | 1430 (1330) |

#### Peak resident memory of the largest process (MB)

| | Cyclops | Blood Browser | Lightpanda | obscura | moli | Chrome headless shell | Chrome |
|---|---:|---:|---:|---:|---:|---:|---:|
| cold start to text of the small page | 25.9 (25.8) | 14.4 (14.4) | 25.6 (25.5) | 27.5 (27.4) | 36.8 (36.7) | 89.5 (89.2) | 200.7 (198.7) |
| text of the large page | 54.9 (54.6) | 34.9 (34.3) | 32.4 (32.1) | 48.7 (48.4) | 69.4 (69.0) | 117.3 (113.9) | 207.8 (207.5) |
| small static page | 24.1 (24.1) | 12.7 (12.6) | 25.2 (25.1) | 27.5 (27.4) | 41.8 (41.7) | 89.4 (89.4) | 200.9 (199.2) |
| large page (5,000 elements, CSS) | 39.8 (39.6) | 26.8 (26.6) | 30.0 (29.8) | 48.7 (48.3) | 58.3 (58.0) | 114.1 (114.0) | 207.9 (207.5) |
| client-rendered app (2,000 rows) | 50.2 (50.0) | 31.4 (31.3) | 38.9 (38.7) | 51.0 (50.8) | 59.9 (59.6) | 147.7 (147.6) | 206.0 (205.7) |
| JavaScript compute loops | 45.8 (45.7) | 30.4 (29.7) | 42.9 (42.6) | 43.8 (43.4) | 58.1 (57.9) | 97.8 (97.7) | 200.7 (198.8) |

#### Headless Chrome, all processes (sampled)

| | Chrome headless shell | Chrome |
|---|---:|---:|
| cold start | 294.6 MB resident, 260 ms CPU | 771.9 MB resident, 1320 ms CPU |
| text of the large page | 379.9 MB resident, 410 ms CPU | 1024.8 MB resident, 1590 ms CPU |
| small static page | 313.1 MB resident, 260 ms CPU | 721.7 MB resident, 1280 ms CPU |
| large page (5,000 elements, CSS) | 380.4 MB resident, 420 ms CPU | 1015.1 MB resident, 1580 ms CPU |
| client-rendered app (2,000 rows) | 415.7 MB resident, 410 ms CPU | 1024.8 MB resident, 1560 ms CPU |
| JavaScript compute loops | 295.9 MB resident, 260 ms CPU | 778.7 MB resident, 1330 ms CPU |

#### Memory of `serve` with the large page open (MB, all processes)

| | Cyclops | Blood Browser | Lightpanda | obscura | moli | Chrome headless shell | Chrome |
|---|---:|---:|---:|---:|---:|---:|---:|
| 1 page, physical footprint | 15.7 (14.7) | 28.3 (28.1) | 13.6 (13.6) | 28.3 (28.3) | 16.8 (16.8) | 90.3 (90.2) | 278.9 (278.4) \* |
| 10 pages, physical footprint | 93.3 (92.3) | 229.5 (227.6) | 37.7 (37.7) | 126.9 (125.8) | 88.1 (87.0) | 500.8 (500.7) | 677.3 (656.2) |
| 1 page, sum of resident sizes | 37.4 (37.2) | 60.0 (59.2) | 31.7 (31.6) | 53.5 (53.2) | 62.1 (61.4) | 367.4 (364.1) | 1029.7 (1024.1) |
| 10 pages, sum of resident sizes | 125.2 (125.0) | 397.6 (394.9) | 56.9 (56.6) | 145.1 (144.0) | 136.1 (135.8) | 1436.2 (1423.1) | 2200.7 (2187.1) |
| processes with 10 pages | 1 | 12 | 1 | 1 | 1 | 14 | 20 |

\* From 2026-12-24; this one measurement of Chrome has failed since.

All seven fetched the style sheet, the script and the JSON. Chrome also asked for a favicon.

## Where Cyclops loses

[Blood Browser](https://github.com/context-dot-dev/blood-browser) is written in Blood as well, with a JavaScript engine of its own instead of V8. It starts more than three times as fast (7 ms against 23), has the large page ready in 15 ms where Cyclops takes 36, and its program is half the size. Lightpanda holds ten large pages in 38 MB, Cyclops in 93, moli in 88. obscura starts about 6 ms sooner and is a little faster at computing.

The text of the large page takes Cyclops 99 ms, obscura and Lightpanda 40. Cyclops lays the page out first, to leave out what cannot be seen. Blood Browser needs 261 ms for it.

Cyclops spends 4 ms of its start on the sandbox, and `--no-sandbox` leaves that out.

## Where it does well

The app: 70 ms, the same as Lightpanda, with Blood Browser at 80. JavaScript that computes runs faster than in Blood Browser. Ten large pages take 93 MB in one process, against 127 MB for obscura and 230 MB for Blood Browser, which gives every page a process. Except for Blood Browser's, the other installs are at least 1.8 times as large.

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
