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
2. **The shared tests for CSS.** Those for encodings pass almost completely. Of `html/semantics` and `dom/events` 70% pass. Next are the conditions of `@supports`, and values as `getComputedStyle` gives them.
3. **Scripts in frames of the same origin.** Once a page reaches into such a frame, the scripts in it stop. It needs a second context in the same V8, and some 4,000 of the shared tests fail for this alone.
4. **HTTP/2.** Pages with a hundred small files load faster, and a few servers want nothing else. Blood's `pkg/http` has the frames and the compression of headers.
5. **Events of animations.** Pictures show where an animation ends. A page that waits for `animationend` or `transitionend` waits forever.
6. **Scripts that were compiled before.** V8 can keep what it made of a script, and a profile has a place for it. A large application would open faster the second time.
7. **The rest of painting.** Screenshots and canvases work. Missing are filters (`filter` in style sheets and of a canvas), AVIF images, and in a PDF the letters as shapes, headers and footers.
8. **Layout of what changed.** Every change lays the whole page out again. The app of the [benchmarks](benchmarks.md) takes nearly twice as long as in Lightpanda, and this is the first suspect.
9. **Smaller pages.** Ten large pages take 86 MB, and less than half of that in Lightpanda. Find out what of it is styles and boxes that nobody has asked for yet.
10. **A debugger.** V8 has one, and `Debugger` is what is missing of the protocol for it.

## Later

- HTTP/3, certificates of clients, WebDriver, and a build for Windows.
- A process for each site. The sandbox keeps a page away from the machine, and a tab that runs into a mistake in the Blood part falls alone, but all tabs still share one process.
- Style sheets of other sites sealed like scripts and pictures. Their text still passes through JavaScript that a hostile page can listen to.
- The `sandbox` attribute of iframes.
- Some large sites render only in part, see the table in [benchmarks.md](benchmarks.md).
- Transactions of IndexedDB lock a database within one page only. Two pages that write the same record at the same moment can each see their own value until one of them is loaded again.
- `Tracing` and `HeapProfiler`, `Temporal`, and JSPI for WebAssembly.
- WebGL, audio and video.

## Not planned

Getting past bot checks, such as Cloudflare's, or hiding that the browser is automated. Such sites show the check and not the page.
