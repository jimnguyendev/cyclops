# Browser tasks on Cyclops 0.15.0

On this Mac, Cyclops finished ten concurrent order lookups in **54.2 ms** and a lookup with a screenshot and a searchable PDF in **75.1 ms**. Lightpanda was quicker on single agent tasks, moli at 25 concurrent lookups and obscura on screenshots. Browser speed alone did not establish the lowest cost per completed task.

The tasks are reproducible local applications, including production React and Quill. A deterministic program takes the part of an agent. This measures the browser, the observations sent to a planner and final outputs. No language model chose actions or incurred charges. There are no third-party sites, network delays, real accounts or challenges here.

The separate [OpenCode Go trial](agent-cost.md) lets a model choose actions and counts its actual CLI usage.

## Results

Measured on 1 January 2027 on an Apple M1 Max, macOS arm64, Node 26.15.1. Each browser had an untimed round and seven measured rounds. Each attempt starts a new process with an empty profile. First position rotates. Every browser was the newest release of that day. [Every attempt](trials/tasks.json) is in the repository. The load average rose from 10 to 39 during the two tables of this section, when the system indexed files. The means of the seven rounds stayed within 20% of each other for every browser. The machine was quiet for the concurrent lookups and the export.

Each cell gives **verified attempts / attempts** and **total wall ms divided by verified attempts**, charging time spent on failures too. A dash means no qualifying output. Compare like coverage first. One slow timeout can dominate that ratio.

### DOM and JavaScript

<!-- agent -->
| Browser | Agent |
| --- | ---: |
| Cyclops 0.15.0 | 35/35 · 48.9 |
| Blood Browser 0.1.14 | 35/35 · 52.2 |
| Lightpanda 1.0.11 | 35/35 · 36.7 |
| obscura 0.3.0 | 28/35 · 671.6 |
| moli 1.1.39 | 35/35 · 61.8 |
| Chrome headless shell 159.0.8154.112 | 35/35 · 198.4 |
| Chrome 159.0.8154.113 | 35/35 · 490.9 |
<!-- /agent -->

- **Agent.** Enter an order number, follow the tracking link and check the parcel and pickup location. Filter 180 products and reserve the cheapest desk. Filter 120 tickets and resolve the urgent one by POST. Buy three seats in React 18.3.1 and verify the total. Type Vietnamese into Quill 2.0.3, save and verify after navigation. On obscura the expected editor text did not appear within 2.5 seconds under this driver. It completed the other four tasks. The timeout describes this integration, not a general inability to edit. Blood Browser 0.1.12 missed the same task in December, and 0.1.14 completes it.

### Rendering with page styles

[Lightpanda 1.0](https://lightpanda.io/blog/posts/lightpanda-1-0) intentionally converts Markdown to PNG and PDF. It [uses some CSS for content filtering](https://lightpanda.io/docs/reference/browser-tools), including display rules. Its output serves a different purpose from reproducing the original page layout. We keep its raw renders for inspection and exclude it from visual rankings.

<!-- render -->
| Browser | PNG | Searchable PDF |
| --- | ---: | ---: |
| Cyclops 0.15.0 | 28/28 · 52.1 | 28/28 · 70.3 |
| Blood Browser 0.1.14 | 28/28 · 79.8 | 21/28 · 105.7 |
| obscura 0.3.0 | 28/28 · 29.2 | 0/28 · — |
| moli 1.1.39 | 28/28 · 99.9 | 28/28 · 98.0 |
| Chrome headless shell 159.0.8154.112 | 28/28 · 212.0 | 28/28 · 190.3 |
| Chrome 159.0.8154.113 | 28/28 · 525.7 | 28/28 · 526.2 |
<!-- /render -->

- **Screenshot and PDF.** A canvas dashboard, a flight pass, an invoice table and a two-sheet guide with an image. Three examples come from this repository's demo. Chrome's first measured render is the reference, so a perfect match for Chrome is expected. Blood Browser missed the dashboard in print. **All 28 obscura PDFs passed visually** but none returned the required text with pdftotext. For a picture-only PDF, obscura averaged 39.6 ms. Cyclops PDFs had a median size of 87.0 KB versus 37.3 KB for moli. Cyclops uses a raster page with selectable text.
- **Validation.** PNG must be 900 × 570. Each PDF must have the right page count, dimensions within one pixel at 96 dpi and the specified strings on each page. Each raster needs mean absolute RGB error ≤ 4.5% and edge F1 ≥ 0.80. Edges have local grayscale range above 45 in a 3 × 3 window, matched within three pixels. These are approximate gates. A misspelled word or a small omitted detail can pass. PDF colors and text extraction are tested separately.

## Concurrent lookups and a complete export

These follow-up tests were chosen after the first results. Each batch has one fresh process and a separate tab for every order. All browsers returned the right parcel for all 70 and 175 lookups. Times below are **median wall ms for the entire batch**, and RAM is the total process-tree footprint sampled after a 300 ms settling period. These are shared sessions, not isolated users.

The first row times a separate single-tab task from startup through lookup, verification, PNG and searchable PDF capture of the same collection slip. It reports the median over seven attempts. The lookup uses the same form and tracking flow as the concurrent test.

<!-- tasks -->
| Task | Cyclops 0.15.0 | Blood Browser | Lightpanda | obscura | moli | Chrome headless shell | Chrome |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Lookup + PNG + PDF | 75.1 ms | 107.1 ms | Outside scope | No searchable text | 144.7 ms | 239.8 ms | 591.1 ms |
| 10 orders | 54.2 ms | 109.3 ms | 64.0 ms | 119.4 ms | 77.3 ms | 326.8 ms | 652.0 ms |
| 25 orders | 92.1 ms | 148.1 ms | 116.1 ms | 260.4 ms | 88.2 ms | 599.0 ms | 1008.5 ms |
| RAM for 10 orders | 54.5 MB | 334.4 MB | 25.2 MB | 54.5 MB | 56.6 MB | 252.0 MB | 447.5 MB |
| RAM for 25 orders | 122.7 MB | 572.9 MB | 34.6 MB | 119.5 MB | 124.8 MB | 565.2 MB | 786.6 MB |
<!-- /tasks -->

There is a latency and CPU tradeoff. For the complete export, Cyclops and Blood Browser both used about 96 CPU ms and moli 104. For ten lookups, Cyclops spent 28.7 CPU ms per order, Lightpanda 13.3 and obscura 11.4. CPU is a snapshot of live processes from ps with 10 ms resolution. It misses helpers that already exited. Summed RSS at completion double-counts shared pages. Neither that nor the settled footprint is peak memory.

## What drives agent cost?

The driver uses CDP, reads normalized innerText and an array of control labels, then acts by index with DOM click, focus and Input.insertText. It polls for known readiness markers, excluded from model context. Synthetic clicks do not test pointer hit detection. The same policy runs everywhere. Timing includes startup, CDP setup, navigation, interaction and transport of results. File writes, comparison and cleanup are outside the timer.

Count each observation JSON once with o200k_base. The six browsers that finished all tasks returned **1,100.8 tokens per success** each. On Cyclops the catalog and inbox account for 5,302 of 5,504 tokens across the five tasks. A separate three-round test with `--brief` caps the first read at 280 characters and eight controls, marks truncation and fetches the full view on a miss. It used **369.4 tokens per success** on all six, down 66.4% with unchanged pass rates. This is an option in the benchmark client only. An unknown page may require extra calls.

For any input price per million tokens T and CPU price per core-hour C, the scenario cost for 1,000 successes is `tokensPerSuccess × T / 1000 + cpuMsPerSuccess × C / 3600`. Include failed attempts in both numerators. With example inputs T = $1 and C = $0.04, Cyclops goes from $1.10150 to $0.37014. Lightpanda goes from $1.10109 to $0.36969. Fine differences are below useful precision. Prices are illustrative. Actual tool schemas, prompts, history, cached tokens, model decisions, image inputs, retries, memory provisioning and network charges are outside this estimate.

## Reproduce

Use Node 22+, macOS for process measurements, Python 3.11+, Poppler (pdftoppm and pdftotext), NumPy, Pillow and tiktoken. The first tokenizer load downloads its vocabulary. The React and Quill assets come from the existing editor test dependencies.

```sh
work=$(mktemp -d)
cp tools/editors/package.json "$work/"
npm install --prefix "$work"
python3 -m venv "$work/py"
"$work/py/bin/pip" install numpy==2.4.6 pillow==12.3.0 tiktoken==0.12.0
export CYCLOPS_BIN=/absolute/path/to/cyclops
# Set the other *_BIN variables as in docs/benchmarks.md.
node tools/bench-tasks.mjs --editors "$work" --out "$work/full" --python "$work/py/bin/python"
node tools/bench-tasks.mjs --editors "$work" --batch 10 --out "$work/ten" --python "$work/py/bin/python"
node tools/bench-tasks.mjs --editors "$work" --batch 25 --out "$work/twentyfive" --python "$work/py/bin/python"
node tools/bench-tasks.mjs --editors "$work" --kinds proof --out "$work/proof" --python "$work/py/bin/python"
node tools/bench-tasks.mjs --editors "$work" --kinds agent --brief --runs 3 --out "$work/brief" --python "$work/py/bin/python"
CPU_HOUR=0.04 INPUT_MILLION=1 "$work/py/bin/python" tools/tasks/score.py "$work/full"
"$work/py/bin/python" -B tools/tasks/test_score.py
```

Use `--only cyclops,chrome` for a shorter comparison. Include Chrome as the rendering reference. `--raw` defers scoring. Keep a separate output directory for each invocation. It contains attempts.json, the actual images and PDFs, and scored results.json and results.md. The driver uses the [same binaries and launch setup](benchmarks.md) as the earlier benchmark, enables image loading for Lightpanda and uses moli's default layout on agent tasks, lazy layout on rendering tasks and realtime layout for the combined task.
