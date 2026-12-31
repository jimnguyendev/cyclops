# Repeated learning reports

See the [native vector benchmark](dashboard-native.md) for the newer PDF mode.

The original [short runs](dashboard.md) used a fresh profile for each burst. This experiment adds persistent browser processes, revision checks, bounded tab lifetimes and three PDF resolutions. It uses the same M1 Max, Node, Chromium headless shell and local Vue components as the short runs. Data is synthetic. The print layout has one dashboard and two tables. Chart.js transitions are disabled, and each update must complete before printing.

## First load and file size

With one new tab and the same Cyclops binary, moving both independent data requests ahead of the chart bundle reduced median time from target creation to ready from 111.1 to 84.0 ms across four runs. Chromium went from 130.7 to 109.8 ms. This is an application loading change. A page with dependent requests cannot automatically parallelize them.

At the default 192 dpi, the same report went from 425.1 to 393.3 KiB. The 144 dpi version was 276.7 KiB, and Chromium's native print was 249.4 KiB. The 144 dpi file keeps the sheet dimensions and selectable text while rasterizing the visible page at a lower resolution.

| Tabs | Previous PDF (KiB) | Current PDF (KiB) | Previous print (ms) | Current print (ms) | Chromium print (ms) |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 425.1 | 393.3 | 116.5 | 126.7 | 88.1 |
| 4 | 430.5 | 396.4 | 122.4 | 134.2 | 91.5 |
| 8 | 431.0 | 397.0 | 145.5 | 153.6 | 104.0 |

These are per-tab medians for the PNG-then-PDF workflow. The two Cyclops builds used the same host, input and resolution. The smaller lossless encoding cost 8 to 12 ms of additional printing on this Vue workload. The self-contained SVG fixture has a different mix of pixels. Screenshots and decompressed page images are compared against the prior build in the verification step.

## Sustained runs

Each engine used four independent report tabs with one request in progress per tab. The next request starts after the previous file is written. For each revision the host fetches new values over loopback with a 15 ms delay, updates the charts and 40 table rows, and publishes a revision after the page headers agree. Each lane uses different revision IDs. The SDK checks the URL and revision around the print. A failed lane stops without retrying. Printed pages use Cyclops at 144 dpi and Chromium native printing, so throughput here compares deployment settings with different raster characteristics.

Both browsers ran sequentially for 120 seconds each, then for another 60 seconds each with tab replacement every 96 reports per lane. The second run includes the cost of closing and remounting tabs. Initial browser startup and mounting are recorded separately. The timer includes writing the PDFs and drains any request already in progress at the deadline. It excludes offline verification. Process-tree RSS samples every 250 ms plus sampling overhead can miss brief peaks or count shared pages multiple times.

All **11,593** sustained reports passed the offline checks. These figures exclude the 164 short-run reports. The comparison uses one run per condition on one machine. It does not estimate capacity on other hardware or demonstrate long-term stability.

| Tab policy | Browser | Verified | Reports/s | Median update (ms) | Median total (ms) | p95 (ms) | p99 (ms) | Peak RSS (MiB) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 120 s, keep tabs | Cyclops | 3,975 | 33.09 | 36.2 | 120.3 | 129.4 | 133.8 | 845 |
| 120 s, keep tabs | Chromium | 3,764 | 31.35 | 21.1 | 127.2 | 130.7 | 132.9 | 2,044 |
| 60 s, replace every 96 | Cyclops | 1,998 | 33.25 | 32.7 | 118.5 | 129.0 | 174.4 | 545 |
| 60 s, replace every 96 | Chromium | 1,856 | 30.91 | 21.3 | 128.6 | 133.3 | 139.1 | 2,180 |

For a matched 60-second window, Cyclops peaked at 718 MiB without replacement and 545 MiB with it. Median RSS during seconds 50–60 dropped from 604 to 463 MiB. Replacing tabs reduced growth but increased p99 latency. A new tab must load its assets again. Report-level update timing starts after that mount. Total latency includes it.

During the two-minute run Cyclops used about 424 browser CPU seconds and Chromium used 385. Chromium updated the mounted dashboard faster and produced smaller PDFs (median 251 versus 278 KiB). Cyclops spent less time printing (83.5 versus 105.8 ms). CPU time is omitted for the replacement run because process-tree samples lose the accumulated CPU of exited renderer processes.

[Sequential requests](dashboard/sustained/serial.json) · [Same-resolution exports](dashboard/sustained/equal.json) · [120-second run](dashboard/sustained/stress.json) · [Tab replacement](dashboard/sustained/rotated.json)

A pilot exposed a stale table when a sibling selector missed the first appendix after a script element. Both engines printed four pages. The host now creates two persistent tables, updates every cell and checks all three revision headers. Those pilot files were excluded and both measured runs used the corrected host. The offline verifier checks each file's SHA-256, three pages, exact IDs, order and values of all rows, Vietnamese title, totals, line points, radar vertices and doughnut proportions.

## Reproduce

Use the [adapter prerequisites](dashboard.md#rerun). Keep the browser binaries and adapter fixed. Save to a fresh directory each time. The raw data and example reports are in the local benchmark archive.

```sh
export CYCLOPS_BIN="$AFTER" HEADLESS_SHELL_BIN="$CHROMIUM"
node tools/bench-dashboard.mjs --ui "$ADAPTER_DIR" --levels 1 --rounds 4 --serial --out tmp/serial
node tools/bench-dashboard.mjs --ui "$ADAPTER_DIR" --old "$BEFORE" --levels 1,4,8 --rounds 4 --out tmp/equal
node tools/bench-dashboard.mjs --ui "$ADAPTER_DIR" --levels 4 --seconds 120 --dpi 144 --out tmp/stress
node tools/bench-dashboard.mjs --ui "$ADAPTER_DIR" --levels 4 --seconds 60 --dpi 144 --recycle 96 --out tmp/rotated
for run in serial equal stress rotated
do
  python3 tools/check-dashboard.py "tmp/$run"
done
```

The full regression gauge flagged its unrelated four-photo worker task at +7% (151 to 162 ms). Five isolated same-build control pairs took 141 and 140 ms. Five more pairs comparing the previous and current binaries took 138 and 143 ms (+3%, overlapping ranges), below the gauge's 5% threshold. The second photo batch measured 151 ms on both builds. The original flag and both reruns are preserved in the benchmark archive.
