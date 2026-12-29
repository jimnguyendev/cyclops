# Roadmap

The [product strategy](strategy.md) sets the agent priorities and the cost and reliability criteria for expansion. The engineering backlog below tracks browser coverage.

What is missing, roughly in the order it will be done. Numbers are from 2026-12-25 to 27.

The browser is built like an operating system: first what isolates and schedules, then what draws, then the long tail. A tab that hangs hurts more than a rare feature that is missing.

## How the order comes about

In this order, what comes first counts most:

1. What broke for somebody who uses it. An [issue](https://github.com/jimnguyendev/cyclops/issues) with a page in it beats every guess.
2. What keeps it from running unattended for weeks.
3. What similar browsers can do and this one cannot.
4. What the tests that browsers share say. `tools/wpt.mjs` runs them.

## Next

1. **Easy to try.** One line installs it now. `cyclops mcp` lets an agent open, read, click and look at a page without a library in between, and a [skill](../skills/cyclops/SKILL.md) says when to use what. A [Dockerfile](../packaging/Dockerfile) and a script that makes the packages for Homebrew and npm are here, and nothing is published there yet. [Lightpanda](https://github.com/lightpanda-io/browser) has shown how much this counts.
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
