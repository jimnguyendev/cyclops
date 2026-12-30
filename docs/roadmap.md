# Roadmap

Updated 30 December 2026. The [strategy](strategy.md) measures the cost of a verified result across a complete workflow, including failures and retries.

## What works today

| Build | What to try | How to verify |
| --- | --- | --- |
| [0.13.0 release](https://github.com/jimnguyendev/cyclops/releases/tag/v0.13.0) | Reuse a short plan with fresh order IDs. Save a screenshot and searchable PDF. | [Run the two-order demo](integrations.md#using-npx). Check both parcel IDs and the saved files. |
| [0.14.1 release](https://github.com/jimnguyendev/cyclops/releases/tag/v0.14.1) | Search visible text by relevance through MCP or `fetch --query`. Expand by rank and recheck quoted lines with the SDK. | [Compare the CLI and MCP](integrations.md#find-and-quote-a-passage) on the same page. Run `node tools/check-citations.mjs` against the local build to test repeated text and changed pages. |
| 0.14.1 SDK | Map structured values to fields and bind a plan to current controls. | [Field mapping](trials/fields/README.md) and [MiniWoB++](trials/miniwob/README.md) cover different parts of the workflow. |

Check `cyclops fetch --help` for `--query` and the MCP schema for `query`. The [build instructions](../CONTRIBUTING.md#building) use Blood 0.0.28.

## Next milestones

1. **Find and verify a passage.** The [100-page comparison](trials/retrieval/README.md) found 93 supporting paragraphs at 5,500 bytes and 95 at 13,500. Test a smaller first read with one optional expansion against the default on fresh pages. Include missing answers, repeated phrases, paraphrases and pages that change between reads. Require a supporting source line. Count every expansion and abstention.
2. **Finish a multi-page lookup.** Use the three [missed interactive tasks](trials/miniwob/README.md#every-task) as regressions. Read again after a result list changes, reject stale actions and stop on repeated views. Verify the final record independently and check that no write runs twice.
3. **Measure adoption.** Freeze a fresh set of independent workflows and the comparison agent before running them. Track onboarding to the first verified task against the 30-second target and ask pilot teams whether they return the following week. Apply the [cost and correctness criteria](strategy.md#what-counts-as-a-win) before claiming a general saving.

## Browser coverage

Reproducible [page failures](https://github.com/jimnguyendev/cyclops/issues) and problems that stop unattended runs take priority. The coverage and memory figures below come from 25–27 December 2026. Run `tools/wpt.mjs` for current web platform results.

1. **Distribution.** The [installer](../install.sh), [MCP setup](integrations.md#mcp), [agent skill](../skills/cyclops/SKILL.md) and [Dockerfile](../packaging/Dockerfile) are available. The npm launcher is distributed through GitHub releases. Verify each platform and the agent examples before tagging the next release.
2. **The shared tests for CSS.** Those for encodings pass almost completely. Of `dom` 96% pass. Conditions such as those of `@supports` are read properly now; keyword sizes such as `stretch` and `max-content`, `all`, `revert-layer` and spaces that are kept at the end of a line work since. Of the tests for cascade, lists and sizes 44% pass (38% before that); with nine more folders of CSS (flexbox, fonts, grid, position, pseudo, tables, text, values and cssom-view) it is 36%. Next there are `subgrid`, the static position in flex boxes, animating more values, choosing a font by `font-stretch`, and margins of `auto`, which `getComputedStyle` should give in pixels.
3. **The rest of painting.** Screenshots and canvases work. Missing are AVIF images, the text in SVG files, and in a PDF the letters as shapes and named pages.
4. **Layout of what changed.** Blocks that did not change are kept from one layout to the next, so a new message costs a quarter of what it did in a made-up chat. In a real one most of the time goes to its own scripts, and the gain was about a tenth. Counters are counted again, and a changed number in `::before` or `::after` makes its box and the boxes around it change too. Nothing is kept with counters in list markers or with container queries, nor after a style sheet, a font or the size of the window has changed. `Performance.getMetrics` tells how many layouts a page asked for and how long they took.
5. **Smaller pages.** Lightpanda holds ten large pages in about half the memory. Of the 9 MB that one more large page takes here, 4 are there before it has any content: every tab has a V8 of its own, so that one that hangs or runs out of memory does not take the others along. Lightpanda has one for all pages of a client. Scripts that touch every element take 2.6 MB, the tree 2.1, styles 0.2. Tabs of the same site could share a V8 if somebody asks for it. This waits for a page that needs it.
6. **Editors and logins.** Draft.js, Lexical, ProseMirror, Slate and Quill hold the same after typing, pasting, mentions and undo as in Chrome (`tools/editors.mjs`). Signing in, sealed profiles and uploads are tried on a site of our own (`tools/signin.mjs`). No real site has been tried with an account yet. Google's sign-in script loads since the `User-Agent` has the form of Chrome's with `Cyclops` at its end; whether Google then lets somebody in is not tried. Dragging files in with `Input.dispatchDragEvent` is missing. Every key looks at the whole editor, 30 ms in one with 1,500 paragraphs.
7. **A debugger.** V8 has one, and `Debugger` is what is missing of the protocol for it.

## Later

- HTTP/3, certificates of clients, WebDriver, and a build for Windows.
- A process for each site. The sandbox keeps a page away from the machine, and a tab that runs into a mistake in the Blood part falls alone, but all tabs still share one process.
- Style sheets of other sites sealed like scripts and pictures. Their text still passes through JavaScript that a hostile page can listen to.
- Animations of `::before` and `::after` send no events, and a style in the middle of a transition is already the one at its end.
- A frame of the same origin whose files reach for the page around it starts again there, so what its scripts did before that is done twice. If the page itself says `parent.x`, this does not happen.
- Some large sites render only in part, see the table in [benchmarks.md](benchmarks.md).
- Transactions of IndexedDB lock a database within one page only. Two pages that write the same record at the same moment can each see their own value until one of them is loaded again.
- `Tracing` and `HeapProfiler`, `Temporal`, and JSPI for WebAssembly.
- WebGL, audio and video.

## Not planned

Getting past bot checks, such as Cloudflare's, or hiding that the browser is automated. Such sites show the check and not the page.
