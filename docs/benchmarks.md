# Benchmarks

Cyclops against [Blood Browser](https://github.com/context-dot-dev/blood-browser), [Lightpanda](https://github.com/lightpanda-io/browser), [obscura](https://github.com/h4ckf0r0day/obscura), [moli](https://github.com/lexmount/moli) and headless Chrome.

All were measured on 2026-12-26 on 10 cores, with a load average of about 4. moli had a run of its own next to Cyclops a few minutes later. Treat differences of a few milliseconds as noise.

## Running it

```sh
tools/dev.sh release                                 # prints the path of the binary
node tools/bench.mjs --ours PATH_TO_BINARY           # 7 runs per cell
node tools/bench.mjs --ours PATH_TO_BINARY --full    # 21 runs per cell
```

Other options: `--obscura PATH`, `--moli PATH`, `--lightpanda PATH`, `--blood-browser PATH`, `--chrome PATH`, `--runs N`, `--only cyclops,moli`, `--out DIR`, and `--serve-pages PORT` to try a browser on the test pages by hand. `CYCLOPS_BIN`, `OBSCURA_BIN`, `MOLI_BIN`, `LIGHTPANDA_BIN`, `BLOOD_BROWSER_BIN` and `CHROME_BIN` work too. The result goes to `bench.json` and `bench.md` in `--out` (by default `cyclops-bench` in the temporary directory). It needs macOS and Node 22 or newer, and no packages. The default run takes about 3 minutes.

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
- Memory rows and Chrome's sampled rows have 3 runs (7 with `--full`). Everything else has 7.

### Commands and waiting

| | text of a page | answer of a page |
|---|---|---|
| Cyclops | `fetch URL --text` | `fetch URL --wait 10000 --eval` |
| obscura | `fetch URL --dump text` | `fetch URL --eval` |
| moli | `fetch URL --dump markdown` | `fetch URL --eval` |
| Lightpanda | `fetch --dump markdown URL` | `fetch --dump html URL` |
| Blood Browser | `text URL` | the same |
| Chrome | `--headless=new --dump-dom` | the same |

The default wait of Cyclops, obscura and moli ends before the app page has finished. Each got its own way to wait on that page: Cyclops `--wait 10000` (the page clock skips idle time), obscura `--selector '#done:not(:empty)' --dump text` (with `--selector` it ignores `--eval`), moli `--wait idle`, Lightpanda `--wait-selector '#done:not(:empty)'`, Blood Browser `--wait-for '#done:not(:empty)'`, Chrome `--virtual-time-budget=10000`. obscura also needs `--allow-private-network` to load from localhost. Lightpanda leaves style sheets out unless told otherwise, so it gets `--load-resources stylesheet`, and its telemetry is switched off. Blood Browser has an `eval` too, but it takes about 120 ms and 400 MB more than the other commands, so the answer is read from the text.

So the outputs are not identical: moli has no text dump, and Chrome's command line returns HTML. The browsers may also treat timer delays differently; the delays on these pages are a few milliseconds.

## Machine and versions

Apple M1 Max, 10 cores, 32 GB, macOS 27.2.1 (arm64), Node 26.15.1.

Cyclops e82230c (newer than 0.7.2), Blood Browser 0.1.1, Lightpanda 1.0.11, obscura 0.2.9, moli 1.1.36, Google Chrome 159.0.8154.113.

## Results

Median (minimum). Sizes in MB of 1,000,000 bytes. All six browsers answered every page correctly in every run.

#### Size (MB)

| | Cyclops | Blood Browser | Lightpanda | obscura | moli | Chrome |
|---|---:|---:|---:|---:|---:|---:|
| main binary | 50.5 | 24.8 | 92.6 | 73.3 | 106.3 | 540.4 |
| whole install | 50.5 | 24.8 | 92.6 | 142.8 | 106.4 | 791.4 |

#### Wall time (ms)

| | Cyclops | Blood Browser | Lightpanda | obscura | moli | Chrome |
|---|---:|---:|---:|---:|---:|---:|
| cold start to text of the small page | 23.4 (22.7) | 6.7 (6.5) | 22.8 (22.2) | 16.3 (15.7) | 25.1 (24.6) | 515 (482) |
| small static page | 21.4 (20.1) | 6.8 (6.5) | 23.2 (22.4) | 16.4 (15.8) | 27.4 (26.6) | 514 (495) |
| large page (5,000 elements, CSS) | 36.4 (35.0) | 272 (261) | 47.1 (37.5) | 38.6 (38.3) | 89.3 (84.5) | 607 (579) |
| client-rendered app (2,000 rows) | 100 (97.4) | 79.3 (78.9) | 70.7 (69.6) | 2312 (2305) | 278 (268) | 613 (600) |
| JavaScript compute loops | 37.8 (36.7) | 57.2 (57.0) | 45.8 (37.8) | 33.3 (33.1) | 43.2 (42.7) | 495 (486) |
| `serve` to first page evaluated over CDP | 25.6 (24.7) | 10.0 (9.8) | 22.0 (21.5) | 19.6 (19.0) | 33.6 (29.3) | 397 (388) |

#### CPU time, user + system (ms, 10 ms steps)

| | Cyclops | Blood Browser | Lightpanda | obscura | moli | Chrome |
|---|---:|---:|---:|---:|---:|---:|
| cold start to text of the small page | 10 (10) | 0 (0) | 10 (10) | 0 (0) | 0 (0) | 1370 (1320) |
| small static page | 10 (10) | 0 (0) | 10 (10) | 0 (0) | 20 (10) | 1360 (1270) |
| large page (5,000 elements, CSS) | 30 (30) | 250 (250) | 30 (20) | 40 (40) | 70 (70) | 1580 (1560) |
| client-rendered app (2,000 rows) | 110 (100) | 70 (70) | 50 (40) | 2330 (2310) | 260 (250) | 1600 (1580) |
| JavaScript compute loops | 30 (30) | 50 (50) | 40 (20) | 20 (20) | 30 (30) | 1320 (1290) |

#### Peak resident memory of the largest process (MB)

| | Cyclops | Blood Browser | Lightpanda | obscura | moli | Chrome |
|---|---:|---:|---:|---:|---:|---:|
| cold start to text of the small page | 26.0 (25.9) | 14.4 (14.4) | 25.6 (25.5) | 27.5 (27.4) | 36.8 (36.7) | 201.6 (199.1) |
| small static page | 24.2 (24.1) | 14.5 (14.4) | 25.2 (25.2) | 27.5 (27.5) | 41.7 (41.7) | 201.9 (199.0) |
| large page (5,000 elements, CSS) | 39.8 (36.1) | 35.0 (34.6) | 29.9 (29.8) | 48.4 (48.0) | 58.2 (54.6) | 207.5 (207.3) |
| client-rendered app (2,000 rows) | 53.8 (53.7) | 32.6 (32.1) | 38.9 (38.6) | 50.9 (50.9) | 59.8 (59.5) | 205.8 (205.6) |
| JavaScript compute loops | 45.9 (45.9) | 31.7 (31.7) | 42.9 (42.7) | 43.8 (43.3) | 58.1 (57.9) | 199.4 (199.0) |

#### Headless Chrome, all processes (sampled)

| | resident memory, CPU time |
|---|---:|
| cold start | 734.4 MB resident, 1300 ms CPU |
| small static page | 770.1 MB resident, 1310 ms CPU |
| large page (5,000 elements, CSS) | 1027.8 MB resident, 1550 ms CPU |
| client-rendered app (2,000 rows) | 1032.4 MB resident, 1520 ms CPU |
| JavaScript compute loops | 708.8 MB resident, 1250 ms CPU |

#### Memory of `serve` with the large page open (MB, all processes)

| | Cyclops | Blood Browser | Lightpanda | obscura | moli | Chrome |
|---|---:|---:|---:|---:|---:|---:|
| 1 page, physical footprint | 15.7 (15.7) | 29.3 (28.3) | 13.6 (13.6) | 28.3 (28.3) | 16.8 (16.8) | 278.9 (278.4) \* |
| 10 pages, physical footprint | 92.3 (92.3) | 231.8 (231.8) | 37.7 (37.7) | 125.8 (125.8) | 88.1 (88.1) | 664.6 (663.6) |
| 1 page, sum of resident sizes | 41.9 (41.8) | 60.2 (59.9) | 31.6 (31.5) | 53.6 (53.3) | 65.2 (64.9) | 1030.9 (1027.9) |
| 10 pages, sum of resident sizes | 125.6 (125.5) | 399.9 (399.0) | 56.6 (56.5) | 144.3 (143.9) | 135.6 (135.5) | 2200.0 (2193.4) |
| processes with 10 pages | 1 | 12 | 1 | 1 | 1 | 20 |

\* From 2026-12-24; this one measurement of Chrome has failed since.

All six fetched the style sheet, the script and the JSON. Chrome also asked for a favicon.

## Where Cyclops loses

[Blood Browser](https://github.com/context-dot-dev/blood-browser) is written in Blood as well, with a JavaScript engine of its own instead of V8. It starts more than three times as fast (7 ms against 23), its program is half the size, and it is ahead on the app. Lightpanda renders the app in 71 ms, Cyclops in 100, and holds ten large pages in 38 MB against 92. moli holds them in 88 MB. obscura starts about 7 ms sooner. Cyclops spends 4 ms of its start on the sandbox, and `--no-sandbox` leaves that out.

## Where it wins

The large page: 36 ms, close to obscura and seven times as fast as Blood Browser, which needs 272. Ten of them take 92 MB in one process, against 126 MB for obscura and 232 MB for Blood Browser, which gives every page a process. JavaScript that computes runs faster than in Blood Browser, and the app faster than in moli and obscura. Except for Blood Browser's, the other installs are at least 1.8 times as large. Cyclops paints pages the way they look, and so does Blood Browser: on react.dev, a page of Wikipedia and one of GitHub both came out like Chrome's, and on svelte.dev Blood Browser was closer, with the right fonts and icons. Lightpanda's pictures have the text in its place but no colors or images; those of obscura and moli were not compared.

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
