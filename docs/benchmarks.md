# Benchmarks

Cyclops against [obscura](https://github.com/h4ckf0r0day/obscura), [moli](https://github.com/lexmount/moli) and headless Chrome.

Cyclops, obscura and moli were measured on 2026-12-25 (load average 6.3 at the start, 4.0 at the end, on 10 cores), Chrome earlier that day with the same script on the same machine. Treat differences of a few milliseconds as noise.

## Running it

```sh
tools/dev.sh release                                 # prints the path of the binary
node tools/bench.mjs --ours PATH_TO_BINARY           # 7 runs per cell
node tools/bench.mjs --ours PATH_TO_BINARY --full    # 21 runs per cell
```

Other options: `--obscura PATH`, `--moli PATH`, `--chrome PATH`, `--runs N`, `--only cyclops,moli`, `--out DIR`, and `--serve-pages PORT` to try a browser on the test pages by hand. `CYCLOPS_BIN`, `OBSCURA_BIN`, `MOLI_BIN` and `CHROME_BIN` work too. The result goes to `bench.json` and `bench.md` in `--out` (by default `cyclops-bench` in the temporary directory). It needs macOS and Node 22 or newer, and no packages. The default run takes about 3 minutes.

The obscura and moli binaries are the macOS arm64 archives from their GitHub release pages, unpacked by hand. By default the script looks in `/tmp/bench/obscura/` and `/tmp/bench/moli/*/`.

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
- macOS leaves memory out of the footprint that a program gave back and then used again without saying so, until the system compresses it. V8 does that at times. So the table was checked against the pages that are really in use (`dirty` in `tools/blocks.py`): 85 MB for Cyclops, 87 MB for moli and 117 MB for obscura with ten pages.
- Memory rows and Chrome's sampled rows have 3 runs (7 with `--full`). Everything else has 7.

### Commands and waiting

| | text of a page | answer of a page |
|---|---|---|
| Cyclops | `fetch URL --text` | `fetch URL --wait 10000 --eval` |
| obscura | `fetch URL --dump text` | `fetch URL --eval` |
| moli | `fetch URL --dump markdown` | `fetch URL --eval` |
| Chrome | `--headless=new --dump-dom` | the same |

The default wait of Cyclops, obscura and moli ends before the app page has finished. Each got its own way to wait on that page: Cyclops `--wait 10000` (the page clock skips idle time), obscura `--selector '#done:not(:empty)' --dump text` (with `--selector` it ignores `--eval`), moli `--wait idle`, Chrome `--virtual-time-budget=10000`. obscura also needs `--allow-private-network` to load from localhost.

So the outputs are not identical: moli has no text dump, and Chrome's command line returns HTML. The browsers may also treat timer delays differently; the delays on these pages are a few milliseconds.

## Machine and versions

Apple M1 Max, 10 cores, 32 GB, macOS 27.2.1 (arm64), Node 26.15.1.

Cyclops f2b49b5 (newer than 0.7.1), obscura 0.2.9, moli 1.1.36, Google Chrome 159.0.8154.113.

## Results

Median (minimum). Sizes in MB of 1,000,000 bytes. All four browsers answered every page correctly in every run.

#### Size (MB)

| | cyclops | obscura | moli | chrome |
|---|---:|---:|---:|---:|
| main binary | 48.9 | 73.3 | 106.3 | 540.4 |
| whole install | 48.9 | 142.8 | 106.4 | 791.4 |

#### Wall time (ms)

| | cyclops | obscura | moli | chrome |
|---|---:|---:|---:|---:|
| cold start to text of the small page | 18.1 (17.4) | 17.0 (16.6) | 26.6 (25.2) | 522 (500) |
| small static page | 15.6 (14.9) | 17.2 (16.3) | 29.0 (28.2) | 518 (494) |
| large page (5,000 elements, CSS) | 32.2 (31.4) | 41.3 (38.9) | 96.2 (85.7) | 609 (581) |
| client-rendered app (2,000 rows) | 141 (129) | 2383 (2367) | 285 (271) | 604 (587) |
| JavaScript compute loops | 33.7 (32.0) | 37.4 (34.5) | 44.4 (42.5) | 504 (502) |
| `serve` to first page evaluated over CDP | 17.7 (15.7) | 20.7 (19.4) | 31.7 (28.8) | 414 (392) |

#### CPU time, user + system (ms, 10 ms steps)

| | cyclops | obscura | moli | chrome |
|---|---:|---:|---:|---:|
| cold start to text of the small page | 0 (0) | 0 (0) | 10 (0) | 1340 (1270) |
| small static page | 0 (0) | 0 (0) | 20 (20) | 1340 (1280) |
| large page (5,000 elements, CSS) | 20 (20) | 50 (40) | 80 (70) | 1590 (1570) |
| client-rendered app (2,000 rows) | 150 (130) | 2390 (2370) | 260 (250) | 1580 (1560) |
| JavaScript compute loops | 20 (20) | 30 (20) | 30 (30) | 1380 (1350) |

#### Peak resident memory of the largest process (MB)

| | cyclops | obscura | moli | chrome |
|---|---:|---:|---:|---:|
| cold start to text of the small page | 21.2 (21.2) | 27.4 (27.4) | 36.8 (36.7) | 201.7 (198.8) |
| small static page | 19.9 (19.9) | 27.5 (27.4) | 41.8 (41.7) | 200.5 (199.1) |
| large page (5,000 elements, CSS) | 35.3 (35.2) | 48.7 (48.3) | 58.3 (55.1) | 207.5 (207.2) |
| client-rendered app (2,000 rows) | 50.9 (49.9) | 51.0 (50.9) | 59.9 (59.4) | 205.8 (205.7) |
| JavaScript compute loops | 41.4 (41.4) | 43.6 (43.4) | 58.1 (58.0) | 200.6 (200.0) |

#### Headless Chrome, all processes (sampled)

| | resident memory, CPU time |
|---|---:|
| cold start | 770.9 MB resident, 1270 ms CPU |
| small static page | 750.6 MB resident, 1260 ms CPU |
| large page (5,000 elements, CSS) | 1041.4 MB resident, 1550 ms CPU |
| client-rendered app (2,000 rows) | 1032.6 MB resident, 1520 ms CPU |
| JavaScript compute loops | 736.1 MB resident, 1250 ms CPU |

#### Memory of `serve` with the large page open (MB, all processes)

| | cyclops | obscura | moli | chrome |
|---|---:|---:|---:|---:|
| 1 page, physical footprint | 13.6 (13.6) | 28.3 (28.3) | 16.8 (16.8) | 278.9 (278.4) * |
| 10 pages, physical footprint | 83.9 (83.9) | 125.8 (125.8) | 89.1 (88.1) | 674.0 (669.8) |
| 1 page, sum of resident sizes | 36.3 (36.3) | 53.3 (53.0) | 65.5 (65.0) | 1025.5 (1024.5) |
| 10 pages, sum of resident sizes | 110.0 (109.9) | 144.3 (143.9) | 136.8 (136.4) | 2197.5 (2191.1) |
| processes with 10 pages | 1 | 1 | 1 | 20 |

\* From the day before; on 2026-12-25 this one measurement of Chrome failed.

All four fetched the style sheet, the script and the JSON. Chrome also asked for a favicon.

## Where Cyclops loses

Nowhere by much in this table. obscura prints the small page 1 ms sooner after a cold start, and 1.6 ms later in the next row, which is the same page. That is noise.

## Where it wins

The client-rendered app takes 141 ms, half the time of moli. The large page is ahead of obscura, with less memory. Ten large pages take 84 MB against 89 MB for moli, and the first page of `serve` answers 3 ms before obscura's. The program is less than half the size of the others.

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
