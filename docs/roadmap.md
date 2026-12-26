# Roadmap

What is missing, roughly in the order it will be done. Numbers are from 2026-12-25 and 26.

The browser is built like an operating system: first what isolates and schedules, then what draws, then the long tail. A tab that hangs hurts more than a rare feature that is missing.

## How the order comes about

In this order, what comes first counts most:

1. What broke for somebody who uses it. An [issue](https://github.com/jimnguyendev/cyclops/issues) with a page in it beats every guess.
2. What keeps it from running unattended for weeks.
3. What similar browsers can do and this one cannot.
4. What the tests that browsers share say. `tools/wpt.mjs` runs them.

## Next

1. **Easy to try.** One line installs it now. `cyclops mcp` lets an agent open, read, click and look at a page without a library in between, and a [skill](../skills/cyclops/SKILL.md) says when to use what. A [Dockerfile](../packaging/Dockerfile) and a script that makes the packages for Homebrew and npm are here, and nothing is published there yet. [Lightpanda](https://github.com/lightpanda-io/browser) has shown how much this counts.
2. **The shared tests for CSS.** Those for encodings pass almost completely. Of `dom` 96% pass. Conditions such as those of `@supports` are read properly now; of the twelve folders of CSS that were looked at, 42% pass. Next there are keyword sizes such as `stretch`, `subgrid`, the static position in flex boxes, and animating more values.
3. **The rest of painting.** Screenshots and canvases work. Missing are AVIF images, `::marker`, `all`, the text in SVG files, and in a PDF the letters as shapes, headers and footers.
4. **Layout of what changed.** Every change lays the whole page out again. It was the first suspect for the slow app of the [benchmarks](benchmarks.md), but measured, most of that was `children[i]` counting from the start after every change, which is mended. So measure first what a page loses here.
5. **Smaller pages.** Lightpanda holds ten large pages in about half the memory. Of the 9 MB that one more large page takes here, 4 are there before it has any content: every tab has a V8 of its own, so that one that hangs or runs out of memory does not take the others along. Lightpanda has one for all pages of a client. Scripts that touch every element take 2.6 MB, the tree 2.1, styles 0.2. Tabs of the same site could share a V8 if somebody asks for it. This waits for a page that needs it.
6. **A debugger.** V8 has one, and `Debugger` is what is missing of the protocol for it.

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
