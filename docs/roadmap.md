# Roadmap

Updated 1 January 2027. The [strategy](strategy.md) measures the cost of a verified result across a complete workflow, including failures and retries.

## What works today

| Build | What to try | How to verify |
| --- | --- | --- |
| [0.19.0 release](https://github.com/jimnguyendev/cyclops/releases/tag/v0.19.0) | Print a report with `@page :left`, `@page :right` and `page: wide`, and copy text out of the PDF. Take a screenshot of a Hebrew or Arabic page. | Run `node tools/paper.mjs` and `node tools/turned.mjs`. |
| [0.18.0 release](https://github.com/jimnguyendev/cyclops/releases/tag/v0.18.0) | Take a screenshot over CDP while something fades in or turns. Ask for `naturalWidth` of a picture right after the page has loaded. | Run `node tools/motions.mjs` and `node tools/sizes.mjs`. |
| [0.17.0 release](https://github.com/jimnguyendev/cyclops/releases/tag/v0.17.0) | Open sites whose style sheets come from another domain or use `@import`. Change classes on very large pages. | Run `node tools/origins.mjs` and `node tools/relayout.mjs`. |
| [0.16.0 release](https://github.com/jimnguyendev/cyclops/releases/tag/v0.16.0) | Give an agent short tool descriptions and short pages. Leave pages open without using CPU. | Run `node tools/mcp.mjs` and compare the [cost of 23 tasks](agent-cost.md#through-mcp-servers) with six other sets of browser tools. |
| [0.15.0 release](https://github.com/jimnguyendev/cyclops/releases/tag/v0.15.0) | Render dashboards, export multi-page vector PDFs and run independent report jobs. | [Run the native report checks](integrations.md#selectable-text-and-complex-dashboards) and compare the [benchmark](trials/dashboard-native.md). |
| [0.14.1 release](https://github.com/jimnguyendev/cyclops/releases/tag/v0.14.1) | Search visible text by relevance through MCP or `fetch --query`. Expand by rank and recheck quoted lines with the SDK. | [Compare the CLI and MCP](integrations.md#find-and-quote-a-passage) on the same page. Run `node tools/check-citations.mjs` against the local build to test repeated text and changed pages. |
| 0.14.1 SDK | Map structured values to fields and bind a plan to current controls. | [Field mapping](trials/fields/README.md) and [MiniWoB++](trials/miniwob/README.md) cover different parts of the workflow. |
| 0.15.0 engine | Render chart labels in external SVG images. Search and copy inline SVG labels in PDFs, including rotated axes. | Run `CYCLOPS=./cyclops node tools/shots.mjs` for image, text and multi-page checks. |
| 0.15.0 SDK | [Export a learning dashboard](integrations.md#export-a-learning-dashboard) from one report tab. | Check the class, reporting period, totals and chart labels in the PNG and searchable PDF. |
| 0.15.0 engine | Export concurrent three-page reports with updated Vue charts. | [Local benchmark against Chromium](trials/dashboard.md) covers one, four and eight tabs. |
| 0.15.0 SDK and engine | [Batch exports](integrations.md#smaller-pdfs-and-repeated-exports) with configurable PDF resolution, overlapping fetches and tab replacement. | [Sustained report tests](trials/dashboard-load.md) verify page revisions and compare memory over time. |

Check `cyclops fetch --help` for `--query` and the MCP schema for `query`. The [build instructions](../CONTRIBUTING.md#building) use Blood 0.0.30.

## Next milestones

**Pilot learning reports.** Move from the local component benchmark to a complete authorized dashboard. Verify the class, date range, completion totals, Vietnamese labels, charts and page breaks. Test an empty class, late fonts, a delayed chart transition and production queue patterns. Track time, CPU, peak memory, file size and cost per valid export. Keep student data and access credentials out of shared traces.

The dates below are relative to the start of a pilot cycle. The targets are proposals. Review the work every two weeks and change the experiments when the evidence changes.

### Days 1–30 · Can a team save 30% per verified result?

| When | Work | Evidence for the next decision |
| --- | --- | --- |
| Week 1 | Ask operators for a sanitized failed run, the last bill and their current working script. Replay it on development examples. Reserve unseen sites and workflows for evaluation. | A cost breakdown by step and a written pass condition per task. Pick the largest avoidable expense first. |
| Week 2 | Render HTML, canvas and SVG charts in screen and print layouts. Check the labels and chart values against the input. | Pixel checks for the chart and text extraction for each PDF page, including rotated axes and Vietnamese text. |
| Week 3 | Print long tables and dashboards with delayed fonts and chart updates. Repeat at increasing concurrency. | Check page breaks, repeated headers and isolation across reports. Record cold and warm timings, CPU, memory and failures. |
| Week 4 through day 30 | Freeze both implementations and run the independent comparison. Publish the protocol, aggregate costs and failure categories. | A decision to expand the pilot, fix a specific failure or collect more evidence under the [comparison rules](strategy.md#what-counts-as-a-win). |

**Day 30 decision.** Use at least 100 independent held-out tasks. A hundred class IDs in one template count as one workflow. Divide all costs, including failed runs, retries, fallback and amortized integration, by verified completions. With zero completions report the failure and leave unit cost undefined. Require at least 30% lower cost against the cheapest qualifying alternative, at most two percentage points lower completion, comparable outputs and zero critical wrong actions. If the sample is too small or uncertainty changes the decision, keep the claim open and collect more independent cases.

### Agent experiments after the rendering work

**Read less and still cite the right record.** The [100-page comparison](trials/retrieval/README.md) found 93 supporting paragraphs at 5,500 bytes and 95 at 13,500. On fresh pages, compare one 13,500-byte read with 5,500 bytes followed by at most one expansion of up to 8,000 bytes if the first read lacks support. Keep the same tab, query and scope. This is a proposed experiment. [`answerPage`](integrations.md#find-and-quote-a-passage) currently makes at most one model request. Include paraphrases, repeated phrases, missing answers and changing pages. Recheck the cited line and grade whether it supports the answer. Report correct abstentions separately. Keep 13,500 as the default unless the smaller start lowers cost without losing a verified answer or adding an unsupported one.

**Finish the lookup safely.** Turn the [three MiniWoB++ misses](trials/miniwob/README.md#every-task) into regression checks. For search, wait for the new list before selecting a result. For food ordering, check that the required control is available before proposing it. For the phone book, stop before paying for the same view twice. Reject stale controls and ambiguous matches. A [reused plan](integrations.md#group-independent-jobs) still needs fresh approval and an independent result check. Stop on failed navigation or missing readiness checks. Never replay an uncertain write.

**Measure the browser's contribution.** Run the same jobs with and without plan reuse, then with and without deferred rendering. Compare text, interaction results and required visual evidence at each step. Give the competing browser a tuned planner that can batch actions too. If both save the same amount from batching, report that saving as a planner improvement.

### Days 31–60 · Will teams keep using it?

Start with the [MCP setup](integrations.md#mcp) or the team's [existing Playwright workflow](integrations.md#playwright). Time a cold install through the first verified demo against the 30-second target. Separately record time to the first verified result on the team's own workload, manual help and reasons for reverting.

Aim for **10 external projects** to verify a real task by day 47. For each project, day one is the day of its first success. Aim for **at least five of the first ten** to complete another real task in their second week (days 8–14). That gives the tenth project through day 60. Show late starters separately until their observation window closes. If teams finish the demo but stall on setup, fix the most common integration blocker. If they switch back after actual use, examine their last failed or expensive run before adding another integration.

### Days 61–90 · Do savings persist at normal volume?

Aim for **30 distinct external projects** with a verified real task in the final seven days. Report new and returning projects, the distribution of tasks per project and integrations built independently by users. Repeat the cost comparison at the teams' usual concurrency. Break out jobs that needed visual evidence so their cost stays visible.

Each week, count distinct verified tasks from opt-in projects. Count a retried job once and charge every attempt. Exclude demos, synthetic tests and CI. Operators keep identifiers and page content locally and share aggregate counts. Expand distribution when savings, correctness and repeat usage hold together. If only evidence capture retains users, test that job separately. If repeated fair trials erase the cost advantage, drop the lowest-cost claim.

## Browser coverage

Reproducible [page failures](https://github.com/jimnguyendev/cyclops/issues) and problems that stop unattended runs take priority. The coverage and memory figures below come from 25–27 December 2026. Run `tools/wpt.mjs` for current web platform results.

1. **Distribution.** The [installer](../install.sh), [MCP setup](integrations.md#mcp), [agent skill](../skills/cyclops/SKILL.md) and [Dockerfile](../packaging/Dockerfile) are available. The npm launcher is distributed through GitHub releases. Verify each platform and the agent examples before tagging the next release.
2. **The shared tests for CSS.** Those for encodings pass almost completely. Of `dom` 96% pass. Conditions such as those of `@supports` are read properly now; keyword sizes such as `stretch` and `max-content`, `all`, `revert-layer` and spaces that are kept at the end of a line work since. Of the tests for cascade, lists and sizes 44% pass (38% before that); with nine more folders of CSS (flexbox, fonts, grid, position, pseudo, tables, text, values and cssom-view) it is 36%. Next there are `subgrid`, the static position in flex boxes, animating more values, choosing a font by `font-stretch`, and margins of `auto`, which `getComputedStyle` should give in pixels.
3. **The rest of painting.** Test delayed chart updates, labels in rasterized images and print fidelity. External SVG images are rasterized, so their labels remain pixels. AVIF animation, embedded PDF fonts and named pages are still open.
4. **Layout of what changed.** Blocks that did not change are kept from one layout to the next, so a new message costs a quarter of what it did in a made-up chat. In a real one most of the time goes to its own scripts, and the gain was about a tenth. Counters are counted again, and a changed number in `::before` or `::after` makes its box and the boxes around it change too. Nothing is kept with counters in list markers or with container queries, nor after a style sheet, a font or the size of the window has changed. `Performance.getMetrics` tells how many layouts a page asked for and how long they took.
5. **Smaller pages.** Lightpanda holds ten large pages in about half the memory. Of the 9 MB that one more large page takes here, 4 are there before it has any content: every tab has a V8 of its own, so that one that hangs or runs out of memory does not take the others along. Lightpanda has one for all pages of a client. Scripts that touch every element take 2.6 MB, the tree 2.1, styles 0.2. Tabs of the same site could share a V8 if somebody asks for it. This waits for a page that needs it.
6. **Editors and logins.** Draft.js, Lexical, ProseMirror, Slate and Quill hold the same after typing, pasting, mentions and undo as in Chrome (`tools/editors.mjs`). Signing in, sealed profiles and uploads are tried on a site of our own (`tools/signin.mjs`). No real site has been tried with an account yet. Google's sign-in script loads since the `User-Agent` has the form of Chrome's with `Cyclops` at its end; whether Google then lets somebody in is not tried. Dragging files in with `Input.dispatchDragEvent` is missing. Every key looks at the whole editor, 30 ms in one with 1,500 paragraphs.
7. **A debugger.** V8 has one, and `Debugger` is what is missing of the protocol for it.

## Engine coverage in development

| Area | Native Cyclops | Remaining work |
| --- | --- | --- |
| IndexedDB | Tabs share a queue for open and delete requests. Version changes wait for live connections, readers can run together and writers keep their place in the queue. | Crash recovery under concurrent schema migrations and broader WPT coverage |
| Same-origin frames | Same-origin HTTP documents join the parent before any script runs, including computed parent access. | Navigation from a foreign origin back to the parent and redirects across origins |
| Motion | Generated content has animation events. Transitions, `@keyframes` and `element.animate()` show their values on the way, with mixed units, 3D transforms, filters and shadows. `tools/motions.mjs` compares them with Chrome. | `composite: "add"`, scroll timelines, animated custom properties, generated content on the way |
| Profiling | CDP dispatch spans via Tracing ReportEvents, V8 heap snapshots capped at 64 MiB of serialized JSON | Streaming traces, asynchronous spans, allocation tracking |
| Automation | [Local WebDriver Classic subset](integrations.md#local-webdriver) through the Node SDK, separate process per session | Full conformance and native process isolation by site |
| Large sites | Compare visible text with Chrome using [the site suite](benchmarks.md). | Visual differences, and the time that very large pages take. |

## Native reports and engine limits

The [report SDK](integrations.md#selectable-text-and-complex-dashboards) launches Cyclops. Chromium is a benchmark reference. Each job gets its own process. The [site pool](integrations.md#separate-report-processes) assigns a process per configured report origin and retires it after a bounded batch. Tabs and frames within a job still share a process.

| Area | Implemented and tested | Remaining work |
| --- | --- | --- |
| PDF | [Native vector reports](trials/dashboard-native.md) with embedded fonts, solid fills, bitmap regions and searchable Unicode text. Page styles for `:first`, `:left`, `:right`, `:blank` and named pages. | Vector support for composites, filters and emoji. |
| Images | AVIF decoder in Blood with orientation, alpha and primary image selection. | AVIF inter-frame playback, progressive layers and gain maps. |
| WebGL | CPU rendering in Blood with a GLSL compiler, texture uploads, framebuffer readback, buffer slices, samplers, fences, queries, context loss and restoration, float texture extensions and transform feedback bindings. Adapted from [Blood Browser](https://github.com/context-dot-dev/blood-browser/tree/9c506754218e68f97ae8f6f254641bc4c00d6dac/pkg/webgl) under [MIT](../LICENSES-BLOOD-BROWSER). | Complete WebGL API coverage, broader shader compatibility and conformance testing. |
| Audio and video | Offline WAV and FLAC to PCM, resampling, mixing, canvas streams and VP8 key and delta frames through VideoDecoder. | Device playback, video containers, network streams and full Web Audio graphs. |
| JavaScript | Bundled V8 links temporal_capi 0.2.3. The test262 runner includes Temporal. JSPI runs on bundled V8. | Remaining Temporal test262 failures and cross-platform JSPI testing. |
| Transport and builds | HTTP/1.1 and HTTP/2 by default. [Opt-in HTTP/3, mTLS or both](integrations.md#native-fetch) inside the fetch process for one HTTPS origin. | Automatic protocol negotiation, asynchronous multiplexing, general browser sessions and native Windows binaries. |

## Not planned

Getting past bot checks, such as Cloudflare's, or hiding that the browser is automated. Such sites show the check and not the page.
