# Native vector reports

The [report SDK](../integrations.md#selectable-text-and-complex-dashboards) starts Cyclops. Chromium runs only in the benchmark. This test used the [Vue chart adapter](dashboard.md#rerun) and generated learning records on an Apple M1 Max. No school account or student data was used.

## Fresh tabs

Three rounds at each concurrency level produced 39 three-page PDFs per engine. All 117 files passed the [output checks](../../tools/check-dashboard.py) for the revision on each page, 40 detail rows, Vietnamese title, total and chart pixels. The checker verifies line points, radar vertices and the proportions of the two segments in the doughnut. It does not certify every pixel or test print effects outside this dashboard.

| Engine and PDF mode | Median file size | 1 tab | 4 tabs | 8 tabs | Peak RSS at 8 tabs |
| --- | ---: | ---: | ---: | ---: | ---: |
| Cyclops 050dcf2, raster at 144 dpi | 279.2 KiB | 163.1 ms | 179.4 ms | 259.8 ms | 559.5 MiB |
| Cyclops, vector with 144 dpi bitmap regions | 185.7 KiB | 133.1 ms | 171.1 ms | 209.1 ms | 522.4 MiB |
| Chromium Headless Shell 153.0.8010.12 | 251.0 KiB | 245.0 ms | 278.6 ms | 455.2 ms | 1682.4 MiB |

Times are median wall time per batch from tab creation through PDF transfer. They exclude browser startup and file validation. Size is the median across the 39 files. Chart canvases remain bitmaps. Outlined glyphs and solid geometry account for the rest of the visible pages. The new mode reduced median bytes by 33.5% relative to raster on this workload. The four-tab median time to readiness increased from 98.5 to 106.8 ms even though the batch finished sooner.

[Builds and asset hashes](dashboard/native/burst/meta.json) · [Batch timings and file digests](dashboard/native/burst/runs.jsonl) · [Verification summary](dashboard/native/burst/summary.json)

## Four warm tabs

Each engine ran once for 30 seconds with one pending request per tab. The harness refreshed the data on each request, retired tabs after 96 exports and waited for in-flight requests at the end. It ran Cyclops first. The times include the data request, chart update, print and writing the file. Initial startup, mounting and offline validation are separate.

| Engine | Verified | Reports/s | Update median | Print median | End-to-end p95 | Median PDF | Peak RSS |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Cyclops | 1,487/1,487 | 49.44 | 32.8 ms | 45.1 ms | 87.1 ms | 187.0 KiB | 512.7 MiB |
| Chromium Headless Shell | 977/977 | 32.46 | 21.4 ms | 101.1 ms | 133.0 ms | 250.6 KiB | 2,130.6 MiB |

Chromium updated the charts faster. Cyclops finished more reports because it spent less time printing. The workload is local and the records are generated. This short run cannot establish long-term memory stability or predict results on a different template. RSS sums processes and can count shared memory more than once.

[Builds and asset hashes](dashboard/native/load/meta.json) · [Duration and counts](dashboard/native/load/duration.jsonl) · [Verification summary](dashboard/native/load/summary.json)

## Reproduce

Set the browser paths as in the [load test](dashboard-load.md#reproduce). BEFORE should be the previous Cyclops release build from 050dcf2. Use new output directories.

```sh
node tools/bench-dashboard.mjs --ui "$ADAPTER_DIR" --out tmp/vector-burst --levels 1,4,8 --rounds 3 --old "$BEFORE" --dpi 144 --vector --pdf-only
python3 tools/check-dashboard.py tmp/vector-burst
node tools/bench-dashboard.mjs --ui "$ADAPTER_DIR" --out tmp/vector-load --seconds 30 --levels 4 --dpi 144 --vector --recycle 96
python3 tools/check-dashboard.py tmp/vector-load
```
