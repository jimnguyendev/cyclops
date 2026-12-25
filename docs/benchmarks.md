# Benchmarks

Cyclops against [Lightpanda](https://github.com/lightpanda-io/browser), [obscura](https://github.com/h4ckf0r0day/obscura), [moli](https://github.com/lexmount/moli) and headless Chrome.

All were measured on 2026-12-25 on 10 cores, with a load average of about 3. Chrome had a run of its own with the same script half an hour earlier. Treat differences of a few milliseconds as noise.

## Running it

```sh
tools/dev.sh release                                 # prints the path of the binary
node tools/bench.mjs --ours PATH_TO_BINARY           # 7 runs per cell
node tools/bench.mjs --ours PATH_TO_BINARY --full    # 21 runs per cell
```

Other options: `--obscura PATH`, `--moli PATH`, `--lightpanda PATH`, `--chrome PATH`, `--runs N`, `--only cyclops,moli`, `--out DIR`, and `--serve-pages PORT` to try a browser on the test pages by hand. `CYCLOPS_BIN`, `OBSCURA_BIN`, `MOLI_BIN`, `LIGHTPANDA_BIN` and `CHROME_BIN` work too. The result goes to `bench.json` and `bench.md` in `--out` (by default `cyclops-bench` in the temporary directory). It needs macOS and Node 22 or newer, and no packages. The default run takes about 3 minutes.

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
- macOS leaves memory out of the footprint that a program gave back and then used again without saying so, until the system compresses it. V8 does that at times. So the table was checked against the pages that are really in use (`dirty` in `tools/blocks.py`): 85 MB for Cyclops, 87 MB for moli and 117 MB for obscura with ten pages, in a build of the same day.
- Memory rows and Chrome's sampled rows have 3 runs (7 with `--full`). Everything else has 7.

### Commands and waiting

| | text of a page | answer of a page |
|---|---|---|
| Cyclops | `fetch URL --text` | `fetch URL --wait 10000 --eval` |
| obscura | `fetch URL --dump text` | `fetch URL --eval` |
| moli | `fetch URL --dump markdown` | `fetch URL --eval` |
| Lightpanda | `fetch --dump markdown URL` | `fetch --dump html URL` |
| Chrome | `--headless=new --dump-dom` | the same |

The default wait of Cyclops, obscura and moli ends before the app page has finished. Each got its own way to wait on that page: Cyclops `--wait 10000` (the page clock skips idle time), obscura `--selector '#done:not(:empty)' --dump text` (with `--selector` it ignores `--eval`), moli `--wait idle`, Lightpanda `--wait-selector '#done:not(:empty)'`, Chrome `--virtual-time-budget=10000`. obscura also needs `--allow-private-network` to load from localhost. Lightpanda leaves style sheets out unless told otherwise, so it gets `--load-resources stylesheet`, and its telemetry is switched off.

So the outputs are not identical: moli has no text dump, and Chrome's command line returns HTML. The browsers may also treat timer delays differently; the delays on these pages are a few milliseconds.

## Machine and versions

Apple M1 Max, 10 cores, 32 GB, macOS 27.2.1 (arm64), Node 26.15.1.

Cyclops 79cbf39 (newer than 0.7.2), Lightpanda 1.0.10, obscura 0.2.9, moli 1.1.36, Google Chrome 159.0.8154.113.

## Results

Median (minimum). Sizes in MB of 1,000,000 bytes. All five browsers answered every page correctly in every run.

#### Size (MB)

| | cyclops | lightpanda | obscura | moli | chrome |
|---|---:|---:|---:|---:|---:|
| main binary | 49.2 | 92.4 | 73.3 | 106.3 | 540.4 |
| whole install | 49.2 | 93.0 | 142.8 | 106.4 | 791.4 |

#### Wall time (ms)

| | cyclops | lightpanda | obscura | moli | chrome |
|---|---:|---:|---:|---:|---:|
| cold start to text of the small page | 23.3 (22.8) | 27.5 (24.5) | 18.4 (16.9) | 29.0 (27.3) | 544 (522) |
| small static page | 21.9 (19.9) | 25.6 (24.9) | 18.5 (17.6) | 33.3 (31.6) | 559 (518) |
| large page (5,000 elements, CSS) | 38.3 (36.5) | 41.1 (39.2) | 50.3 (39.7) | 95.1 (87.0) | 655 (623) |
| client-rendered app (2,000 rows) | 142 (141) | 78.1 (72.3) | 2419 (2339) | 292 (272) | 633 (626) |
| JavaScript compute loops | 38.7 (36.3) | 42.4 (39.7) | 38.4 (35.3) | 46.5 (44.3) | 560 (522) |
| `serve` to first page evaluated over CDP | 25.5 (24.4) | 24.6 (22.9) | 21.7 (19.3) | 35.3 (27.9) | 434 (418) |

#### CPU time, user + system (ms, 10 ms steps)

| | cyclops | lightpanda | obscura | moli | chrome |
|---|---:|---:|---:|---:|---:|
| cold start to text of the small page | 10 (10) | 10 (10) | 0 (0) | 10 (10) | 1350 (1320) |
| small static page | 10 (10) | 10 (10) | 0 (0) | 20 (20) | 1330 (1290) |
| large page (5,000 elements, CSS) | 30 (30) | 20 (20) | 50 (40) | 80 (70) | 1640 (1600) |
| client-rendered app (2,000 rows) | 160 (160) | 60 (50) | 2420 (2350) | 270 (250) | 1630 (1610) |
| JavaScript compute loops | 30 (30) | 40 (30) | 30 (20) | 40 (30) | 1360 (1330) |

#### Peak resident memory of the largest process (MB)

| | cyclops | lightpanda | obscura | moli | chrome |
|---|---:|---:|---:|---:|---:|
| cold start to text of the small page | 24.6 (24.2) | 25.6 (25.4) | 27.5 (27.4) | 36.9 (36.8) | 200.3 (199.0) |
| small static page | 23.2 (23.2) | 25.1 (25.0) | 27.5 (27.4) | 41.8 (41.8) | 199.0 (196.8) |
| large page (5,000 elements, CSS) | 37.9 (37.8) | 29.9 (29.8) | 48.7 (48.2) | 58.3 (54.2) | 207.3 (203.7) |
| client-rendered app (2,000 rows) | 52.2 (52.0) | 38.9 (38.8) | 51.7 (50.8) | 59.7 (59.5) | 205.6 (205.4) |
| JavaScript compute loops | 44.6 (44.5) | 43.1 (42.6) | 43.5 (43.4) | 58.1 (58.0) | 199.4 (198.8) |

#### Headless Chrome, all processes (sampled)

| | resident memory, CPU time |
|---|---:|
| cold start | 741.0 MB resident, 1280 ms CPU |
| small static page | 735.1 MB resident, 1300 ms CPU |
| large page (5,000 elements, CSS) | 1016.9 MB resident, 1570 ms CPU |
| client-rendered app (2,000 rows) | 1064.3 MB resident, 1590 ms CPU |
| JavaScript compute loops | 780.5 MB resident, 1340 ms CPU |

#### Memory of `serve` with the large page open (MB, all processes)

| | cyclops | lightpanda | obscura | moli | chrome |
|---|---:|---:|---:|---:|---:|
| 1 page, physical footprint | 14.7 (14.7) | 13.6 (13.6) | 29.4 (29.4) | 16.8 (16.8) | 278.9 (278.4) \* |
| 10 pages, physical footprint | 86.0 (84.9) | 39.8 (38.8) | 129.0 (125.8) | 88.1 (88.1) | 680.3 (674.0) |
| 1 page, sum of resident sizes | 39.3 (38.6) | 31.6 (31.5) | 53.9 (53.8) | 65.6 (65.3) | 1029.5 (1024.6) |
| 10 pages, sum of resident sizes | 113.4 (113.0) | 58.4 (57.9) | 147.2 (144.3) | 136.2 (136.0) | 2204.3 (2197.9) |
| processes with 10 pages | 1 | 1 | 1 | 1 | 20 |

\* From the day before; on 2026-12-25 this one measurement of Chrome failed.

All five fetched the style sheet, the script and the JSON. Chrome also asked for a favicon.

## Where Cyclops loses

Lightpanda renders the app in 78 ms, Cyclops in 142. Ten large pages take less than half the memory there. obscura starts about 5 ms sooner. Cyclops spends 4 ms of its start on the sandbox, and `--no-sandbox` leaves that out.

## Where it wins

The program is about half the size of the next one. The large page is done first, if only by a little. The app takes half the time of moli and a fraction of obscura's. Ten large pages take 86 MB against 88 MB for moli and 129 MB for obscura. And it paints pages the way they look. Lightpanda's pictures have the text in its place but no colors or images; those of obscura and moli were not compared.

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
