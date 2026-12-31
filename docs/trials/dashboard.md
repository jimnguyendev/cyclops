# Concurrent learning reports

For newer builds, see [repeated reports and smaller PDFs](dashboard-load.md). The numbers below describe the earlier encoder and sequential requests. Pass `--serial` to reproduce that request ordering with the current host. The current verifier compares PNG files and the decoded image of each PDF sheet to allow changes in lossless compression.

On an M1 Max with 10 CPU cores and 32 GiB of RAM, the optimized build produced eight PNG and PDF pairs in a median **299 ms**. The previous build took 391 ms and Chromium took 489 ms. Chromium still printed a single PDF faster. The one-tab difference for the combined job was small.

## Measurements

The table shows milliseconds except for the last column. Startup is separate. Wall time covers all tabs in a wave from target creation through receipt of the last file over CDP. Stage times are medians over individual tabs, so they need not add up to the median wall time.

| Tabs | Browser | Startup | Load and update | PNG | PDF | Wave | Peak RSS (MiB) |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | Cyclops before | 17 | 106 | 27 | 181 | 316 | 108 |
| 1 | Cyclops optimized | 17 | 108 | 22 | 117 | 246 | 110 |
| 1 | Chromium | 122 | 123 | 45 | 86 | 253 | 413 |
| 4 | Cyclops before | 17 | 113 | 30 | 195 | 339 | 348 |
| 4 | Cyclops optimized | 17 | 113 | 25 | 125 | 263 | 347 |
| 4 | Chromium | 110 | 172 | 52 | 90 | 341 | 988 |
| 8 | Cyclops before | 18 | 123 | 35 | 208 | 391 | 667 |
| 8 | Cyclops optimized | 18 | 123 | 29 | 136 | 299 | 643 |
| 8 | Chromium | 114 | 277 | 53 | 101 | 489 | 1733 |

Both Cyclops binaries are Blood 0.0.28 release builds from the same working tree based on `5fd187e9`. Only the PNG/PDF scanline encoder changed between them. Opaque canvases count channel differences on packed pixels, then emit just the nonzero differences. The compression settings and raster dimensions stay fixed. The gain comes from encoding. Dashboard load time stayed close to the baseline.

The comparison used Playwright Chromium headless shell 153.0.8010.12, Node 26.15.1 and macOS 27.3.1. Each level had six rounds with rotating browser order and a fresh browser profile each time. Each report opened a separate tab in the same browser. There were two loopback JSON responses with 15 ms delay each and no HTTP cache. Every tab captured PNG first, then printed a three-page document. Disk writes and validation were outside the timer. Process-tree RSS was sampled roughly every 50 ms plus sampling overhead and once after capture. Shared pages can count more than once, especially across Chromium processes. Short peaks and exited children can be missed.

The verifier accepted all 234 PNG/PDF pairs. Each of the 78 optimized pairs matched the corresponding previous build byte for byte. At eight tabs, the optimized build averaged 26.37 verified pairs per second of capture time, compared with 20.43 before and 16.34 for Chromium. These are short bursts. The Cyclops PDF stores raster pages under searchable text. Median PDF size in the eight-tab test was **431 KiB** versus **251 KiB** for Chromium. Median PNGs were 76 and 81 KiB respectively.

The [full regression gauge](dashboard/gauge.txt) found no flagged slowdowns. The separate SVG fixture fell from 219 to 149 ms. Its 32% change measures only printing.

## PDF without a screenshot

Another six rounds per level skipped the PNG step. All 234 PDFs passed the same PDF checks. The 78 optimized PDFs matched the previous build. Median times below include tab creation, both loads, the update and printing, and exclude browser startup.

| Concurrent reports | Before (ms) | Optimized (ms) | Chromium (ms) |
| ---: | ---: | ---: | ---: |
| 1 | 293.9 | 228.2 | 210.1 |
| 4 | 318.1 | 242.4 | 290.1 |
| 8 | 358.2 | 278.9 | 421.1 |

At eight tabs the median peak process-tree RSS was 653 MiB for Cyclops and 1,720 MiB for Chromium. Cyclops benefited from lower load time under contention. Chromium's print step remained faster at every level. For the single report, median printing alone took 119.8 ms in Cyclops and 88.6 ms in Chromium. Try a bounded four- or eight-tab batch on the full application before setting a production limit.

[PDF-only versions](dashboard/pdf-only/meta.json) · [Individual runs](dashboard/pdf-only/runs.jsonl) · [Verification and throughput](dashboard/pdf-only/summary.json)

## Scope and checks

The local host mounted real Vue 3.5.13 line, radar and doughnut components with Chart.js 4.5.0 and synthetic values. It mounted an initial series and applied a second version after a fetch, with chart transitions disabled for export. It checked a changed canvas point before declaring readiness. The host supplies its own layout and print tables. Authentication, analytics, production APIs, external fonts, interactive tooltips, mid-animation frames, large queues and sustained service traffic were outside the test. Tab-specific IDs check accidental mixing of these reports. They do not establish tenant isolation.

The verifier checks file hashes, page count, title, totals, revision on each page and all 40 scored rows in order. It checks 12 line positions, five radar vertices and doughnut segment proportions on both the screenshot and the rasterized PDF cover. Identical files for the same ID reuse the first successful check. It also compares both Cyclops outputs byte for byte by SHA-256. The checks allow antialiasing differences between browsers.

[Versions and input hashes](dashboard/meta.json) · [Individual runs](dashboard/runs.jsonl) · [Verification and throughput](dashboard/summary.json)

## Rerun

Use a local application adapter exposing `window.charts(data)` in `charts.js` alongside `charts.css`. The [host](../../tools/tasks/dashboard.mjs) specifies the data shape, slots, palette, canvas resolution and update signal. The adapter must resolve after mounting or updating all three charts. The private application bundle is excluded. Changing the adapter or layout requires recalibrating the geometry checks and recording a new baseline.

```sh
node tools/bench-dashboard.mjs --old "$BEFORE" --ours "$AFTER" \
  --headless-shell "$CHROMIUM" --ui "$ADAPTER_DIR" --levels 1,4,8 --rounds 6 --out tmp/new-run
python3 tools/check-dashboard.py tmp/new-run
```

Use a new output directory. Add `--pdf-only` to skip screenshots. The verifier requires Poppler, Pillow and NumPy. Omit `--old` for two browsers. The self-contained `node tools/gauge.mjs "$BEFORE" "$AFTER" --only dashboard --rounds 5` uses a separate three-page SVG fixture and requires no application bundle.
