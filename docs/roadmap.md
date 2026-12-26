# Roadmap

What is missing, roughly in the order it will be done. Numbers are from 2026-12-25.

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
3. **Frames of the same origin.** A page can reach into such a frame and call its functions, and frames with `srcdoc` or written by a script run theirs. They are laid out and painted, and a debugger or an agent works in them as in the page. Missing: a frame that reaches out by itself (`parent.something`) before the page has reached in, and module scripts in frames that were reached into.
4. **The rest of painting.** Screenshots and canvases work. Missing are AVIF images, `::marker`, `all`, the text in SVG files, and in a PDF the letters as shapes, headers and footers.
5. **Layout of what changed.** Every change lays the whole page out again. The app of the [benchmarks](benchmarks.md) takes nearly twice as long as in Lightpanda, and this is the first suspect.
6. **Smaller pages.** Ten large pages take 86 MB, and less than half of that in Lightpanda. Find out what of it is styles and boxes that nobody has asked for yet.
7. **A debugger.** V8 has one, and `Debugger` is what is missing of the protocol for it.

## Later

- HTTP/3, certificates of clients, WebDriver, and a build for Windows.
- A process for each site. The sandbox keeps a page away from the machine, and a tab that runs into a mistake in the Blood part falls alone, but all tabs still share one process.
- Style sheets of other sites sealed like scripts and pictures. Their text still passes through JavaScript that a hostile page can listen to.
- Animations of `::before` and `::after` send no events, and a style in the middle of a transition is already the one at its end.
- The `sandbox` attribute of iframes.
- Some large sites render only in part, see the table in [benchmarks.md](benchmarks.md).
- Transactions of IndexedDB lock a database within one page only. Two pages that write the same record at the same moment can each see their own value until one of them is loaded again.
- `Tracing` and `HeapProfiler`, `Temporal`, and JSPI for WebAssembly.
- WebGL, audio and video.

## Not planned

Getting past bot checks, such as Cloudflare's, or hiding that the browser is automated. Such sites show the check and not the page.
