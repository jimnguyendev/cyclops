# Benchmarks

Cyclops against [obscura](https://github.com/h4ckf0r0day/obscura), [moli](https://github.com/lexmount/moli) and headless Chrome.

Measured on 2026-12-24. The machine was in light use: the load average was 3.8 at the start and 5.0 at the end, on 10 cores. Treat differences of a few milliseconds as noise.

## Running it

```sh
tools/dev.sh build                                   # prints the path of the binary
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

Cyclops 0.4.0 (release build; its column was measured again later the same day, on the same machine and with two cores kept busy, because the others had company too. On a machine with nothing else to do macOS sometimes puts short programs on its slow cores, and then the large page takes 50 ms instead of 30), obscura 0.2.9, moli 1.1.35, Google Chrome 159.0.8154.113.

## Results

Median (minimum). Sizes in MB of 1,000,000 bytes. All four browsers answered every page correctly in every run.

#### Size (MB)

| | cyclops | obscura | moli | chrome |
|---|---:|---:|---:|---:|
| main binary | 9.4 | 73.3 | 108.0 | 540.4 |
| whole install | 9.4 | 142.8 | 108.0 | 791.4 |

#### Wall time (ms)

| | cyclops | obscura | moli | chrome |
|---|---:|---:|---:|---:|
| cold start to text of the small page | 11.8 (11.4) | 18.4 (16.3) | 31.0 (27.6) | 544 (525) |
| small static page | 11.2 (10.8) | 39.2 (16.9) | 35.3 (28.6) | 562 (538) |
| large page (5,000 elements, CSS) | 31.9 (31.2) | 40.4 (39.4) | 90.5 (87.3) | 663 (620) |
| client-rendered app (2,000 rows) | 258 (256) | 2377 (2353) | 291 (272) | 667 (644) |
| JavaScript compute loops | 115 (114) | 36.9 (33.9) | 45.2 (43.2) | 548 (524) |
| `serve` to first page evaluated over CDP | 14.9 (14.6) | 20.2 (19.6) | 32.0 (30.7) | 448 (426) |

#### CPU time, user + system (ms, 10 ms steps)

| | cyclops | obscura | moli | chrome |
|---|---:|---:|---:|---:|
| cold start to text of the small page | 0 (0) | 0 (0) | 20 (10) | 1470 (1360) |
| small static page | 0 (0) | 20 (0) | 20 (20) | 1460 (1340) |
| large page (5,000 elements, CSS) | 20 (20) | 40 (40) | 80 (70) | 1700 (1650) |
| client-rendered app (2,000 rows) | 240 (240) | 2390 (2360) | 270 (250) | 1690 (1660) |
| JavaScript compute loops | 100 (100) | 30 (20) | 40 (30) | 1480 (1450) |

#### Peak resident memory of the largest process (MB)

| | cyclops | obscura | moli | chrome |
|---|---:|---:|---:|---:|
| cold start to text of the small page | 14.8 (14.6) | 27.6 (27.5) | 37.2 (37.1) | 201.7 (200.5) |
| small static page | 14.5 (14.5) | 27.6 (27.5) | 42.0 (41.9) | 201.0 (199.2) |
| large page (5,000 elements, CSS) | 22.9 (22.2) | 48.7 (48.6) | 58.4 (58.3) | 209.7 (207.6) |
| client-rendered app (2,000 rows) | 73.8 (73.6) | 51.2 (51.1) | 59.7 (59.4) | 206.1 (205.9) |
| JavaScript compute loops | 61.8 (61.8) | 44.0 (43.6) | 58.2 (58.1) | 200.8 (200.0) |

#### Headless Chrome, all processes (sampled)

| | resident memory, CPU time |
|---|---:|
| cold start | 757.6 MB resident, 1370 ms CPU |
| small static page | 780.5 MB resident, 1390 ms CPU |
| large page (5,000 elements, CSS) | 1017.1 MB resident, 1610 ms CPU |
| client-rendered app (2,000 rows) | 1067.1 MB resident, 1630 ms CPU |
| JavaScript compute loops | 706.9 MB resident, 1370 ms CPU |

#### Memory of `serve` with the large page open (MB, all processes)

| | cyclops | obscura | moli | chrome |
|---|---:|---:|---:|---:|
| 1 page, physical footprint | 21.5 (21.3) | 28.9 (28.5) | 17.0 (16.9) | 278.9 (278.4) |
| 10 pages, physical footprint | 148.2 (147.5) | 129.1 (126.9) | 87.8 (87.7) | 704.3 (688.9) |
| 1 page, sum of resident sizes | 28.9 (28.6) | 53.7 (53.5) | 65.3 (65.3) | 1025.0 (1021.1) |
| 10 pages, sum of resident sizes | 160.3 (159.6) | 147.3 (145.2) | 135.6 (135.6) | 2191.7 (2180.5) |
| processes with 10 pages | 1 | 1 | 1 | 20 |

All four fetched the style sheet, the script and the JSON. Chrome also asked for a favicon.

## Where Cyclops loses

1. **Computation.** 115 ms against 37 ms for obscura and 45 ms for moli. Both use V8, which compiles JavaScript to machine code. Cyclops 0.4.0 ran bytecode in an interpreter. The longer a page computes, the wider the gap. See the next section for 0.6.0.
2. **Memory with many pages.** Ten large pages take 148 MB against 88 MB for moli and 129 MB for obscura. Every page has its own copy of the objects that the web APIs are made of, and each tab has a thread whose freed memory stays with it. One page takes less than in obscura, because the program around it is small.
3. **Memory of scripts that make many objects.** The client-rendered app peaks at 74 MB against 51 MB and 60 MB. The garbage collector waits until 48 MB have been handed out.

## Where it wins

It is one file of 9 MB. It starts faster than the others, and answers a client first. On the large page it is a little ahead of obscura, at less than half the memory. The client-rendered app takes 258 ms, close to moli and ten times faster than obscura 0.2.9.

## JavaScript against Node

Version 0.6.0 compiles to machine code on ARM processors. Node 26.15.1, 2026-12-25, same machine; the best of 4 runs of the whole program, less the time of an empty one, in ms.

| Program | Node | Cyclops | |
|---|---:|---:|---:|
| sums of square roots | 22 | 68 | 3.1x |
| a `Map` with 200,000 strings as keys | 176 | 637 | 3.6x |
| `JSON` there and back | 87 | 324 | 3.7x |
| sorting 300,000 numbers | 301 | 1,663 | 5.5x |
| a hash over bytes | 27 | 180 | 6.6x |
| `map`, `filter`, `reduce` | 144 | 1,074 | 7.4x |
| building and splitting strings | 35 | 275 | 8.0x |
| recursion, `fib(32)` | 21 | 280 | 13.4x |
| 5 million small objects | 20 | 376 | 18.7x |

Programs this short are about the worst case: a part of the time goes into making the machine code, on the same thread. V8 has several compilers, threads for them, and leaves out objects that nobody keeps.

## Against its own past

The same script, on a build from before the work on speed and on this one. The old numbers come from a busier machine (load 14 to 25), which explains a part of the difference but not most of it.

| | before | now |
|---|---:|---:|
| cold start to text | 54.7 ms | 11.8 ms |
| large page | 78.3 ms | 31.9 ms |
| client-rendered app | 3,733 ms | 258 ms |
| compute | 290 ms | 115 ms |
| `serve` to first page | 85.0 ms | 14.9 ms |
| 1 large page open | 45.0 MB | 21.5 MB |
| 10 large pages open | 219.6 MB | 148.2 MB |

"Now" is 0.4.0. Version 0.6.0, measured alone on 2026-12-25 with a load of 8, needs less memory: 13.6 MB with one large page open and 101.7 MB with ten. The times are the same or a little longer, up to 20 ms for the first page of `serve`. Its memory was read with `top`, because `footprint` did not answer on that day.

## Real sites

Each page was loaded once with `cyclops fetch URL --text` and compared with the text Chrome shows. The share is the part of Chrome's different words that Cyclops printed too. Time includes the network, and test262 was running next to it, so read it only as an order of magnitude.

| Site | Words found | Time |
|---|---:|---:|
| react.dev, en.wikipedia.org, docs.python.org, developer.mozilla.org, news.ycombinator.com, lobste.rs, rust-lang.org, go.dev, quotes.toscrape.com/js, todomvc.com (React), vite.dev, github.com (a repository), tailwindcss.com, svelte.dev | 100% | 0.6 to 5.3 s |
| vuejs.org, nextjs.org/docs | 99% | 1.1 to 3.5 s |
| excalidraw.com | 98% | 4.5 s |
| blood-lang.org | 97% | 8.7 s |
| preactjs.com | 96% | 2.4 s |
| angular.dev | 87% | 6.5 s |
| bbc.com/news | 48% | 10.7 s |
| npmjs.com | 30% | bot check |
| stackoverflow.com | 0% | bot check |
| vnexpress.net | 0% | over 30 s |

bbc.com sometimes hangs up on the TLS greeting; then nothing comes. vnexpress.net keeps the interpreter busy for about a minute, and the comparison gives up after 30 seconds.

Words say nothing about looks or about whether every button works. Sites change, so the table will age.
