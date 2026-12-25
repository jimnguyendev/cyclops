# Benchmarks

Cyclops against [obscura](https://github.com/h4ckf0r0day/obscura), [moli](https://github.com/lexmount/moli) and headless Chrome.

Cyclops and Chrome were measured on 2026-12-25 (load average 1.6 at the start, 6.0 at the end, on 10 cores), obscura and moli on 2026-12-24 (3.8 and 5.0) with the same script on the same machine. Treat differences of a few milliseconds as noise.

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

Cyclops with V8 15.8 (the version after 0.6.0), obscura 0.2.9, moli 1.1.35, Google Chrome 159.0.8154.113.

## Results

Median (minimum). Sizes in MB of 1,000,000 bytes. All four browsers answered every page correctly in every run.

#### Size (MB)

| | cyclops | obscura | moli | chrome |
|---|---:|---:|---:|---:|
| main binary | 49.5 | 73.3 | 108.0 | 540.4 |
| whole install | 49.5 | 142.8 | 108.0 | 791.4 |

#### Wall time (ms)

| | cyclops | obscura | moli | chrome |
|---|---:|---:|---:|---:|
| cold start to text of the small page | 17.8 (16.4) | 18.4 (16.3) | 31.0 (27.6) | 522 (500) |
| small static page | 17.2 (15.8) | 39.2 (16.9) | 35.3 (28.6) | 518 (494) |
| large page (5,000 elements, CSS) | 34.8 (32.1) | 40.4 (39.4) | 90.5 (87.3) | 609 (581) |
| client-rendered app (2,000 rows) | 135 (131) | 2377 (2353) | 291 (272) | 604 (587) |
| JavaScript compute loops | 35.1 (33.4) | 36.9 (33.9) | 45.2 (43.2) | 504 (502) |
| `serve` to first page evaluated over CDP | 22.8 (22.1) | 20.2 (19.6) | 32.0 (30.7) | 414 (392) |

#### CPU time, user + system (ms, 10 ms steps)

| | cyclops | obscura | moli | chrome |
|---|---:|---:|---:|---:|
| cold start to text of the small page | 0 (0) | 0 (0) | 20 (10) | 1340 (1270) |
| small static page | 0 (0) | 20 (0) | 20 (20) | 1340 (1280) |
| large page (5,000 elements, CSS) | 20 (20) | 40 (40) | 80 (70) | 1590 (1570) |
| client-rendered app (2,000 rows) | 140 (130) | 2390 (2360) | 270 (250) | 1580 (1560) |
| JavaScript compute loops | 20 (20) | 30 (20) | 40 (30) | 1380 (1350) |

#### Peak resident memory of the largest process (MB)

| | cyclops | obscura | moli | chrome |
|---|---:|---:|---:|---:|
| cold start to text of the small page | 21.7 (21.6) | 27.6 (27.5) | 37.2 (37.1) | 201.7 (198.8) |
| small static page | 20.4 (20.3) | 27.6 (27.5) | 42.0 (41.9) | 200.5 (199.1) |
| large page (5,000 elements, CSS) | 36.2 (36.1) | 48.7 (48.6) | 58.4 (58.3) | 207.5 (207.2) |
| client-rendered app (2,000 rows) | 50.3 (50.2) | 51.2 (51.1) | 59.7 (59.4) | 205.8 (205.7) |
| JavaScript compute loops | 42.1 (42.1) | 44.0 (43.6) | 58.2 (58.1) | 200.6 (200.0) |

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
| 1 page, physical footprint | 14.7 (14.7) | 28.9 (28.5) | 17.0 (16.9) | 278.9 (278.4) * |
| 10 pages, physical footprint | 96.5 (96.5) | 129.1 (126.9) | 87.8 (87.7) | 674.0 (669.8) |
| 1 page, sum of resident sizes | 37.7 (37.7) | 53.7 (53.5) | 65.3 (65.3) | 1025.5 (1024.5) |
| 10 pages, sum of resident sizes | 128.1 (127.9) | 147.3 (145.2) | 135.6 (135.6) | 2197.5 (2191.1) |
| processes with 10 pages | 1 | 1 | 1 | 20 |

\* From the day before; on 2026-12-25 this one measurement of Chrome failed.

All four fetched the style sheet, the script and the JSON. Chrome also asked for a favicon.

## Where Cyclops loses

1. **Memory with many pages.** Ten large pages take 97 MB against 88 MB for moli.
2. **`serve` until the first page answers.** 23 ms against 20 ms for obscura.
3. **Pages with many large pictures.** Their buffers stay in memory while the page is quiet, see the [roadmap](roadmap.md).

## Where it wins

The client-rendered app takes 135 ms, half the time of moli. The large page is a little ahead of obscura, with less memory. The program is less than half the size of the others.

## Before and after V8

Version 0.6.0 had a JavaScript engine of its own. `tools/gauge.mjs` on the last build with it and on this one, median of 3:

| | own engine | V8 |
|---|---:|---:|
| opening nextjs.org/docs, time of the processor | 1,630 ms | 1,060 ms |
| the same page, most memory | 169 MB | 150 MB |
| the same page, quiet | 102 MB | 59 MB |
| four photos packed by workers | 216 ms | 136 ms |
| the page with the photos, quiet | 111 MB | 139 MB |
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
