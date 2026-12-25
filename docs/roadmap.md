# Roadmap

What is missing, roughly in the order it will be done. Numbers are from 2026-12-25.

The browser is built like an operating system: first what isolates and schedules, then what draws, then the long tail. A tab that hangs hurts more than a rare feature that is missing.

## How the order comes about

In this order, what comes first counts most:

1. What broke for somebody who uses it. An [issue](https://github.com/jimnguyendev/cyclops/issues) with a page in it beats every guess.
2. What keeps it from running unattended for weeks.
3. What similar browsers can do and this one cannot.
4. What the tests that browsers share say. So far only their HTML trees are run here, so for the DOM and CSS nobody knows yet what fails most.

## Next

1. **Easy to try.** One line installs it now. Still missing: Homebrew, a Docker image and an npm package, a skill that teaches an agent when to use which command, and `cyclops mcp`, so that an agent can open, read, click and look at a page without a library in between. [Lightpanda](https://github.com/lightpanda-io/browser) has shown how much this counts.
2. **Proxies.** HTTP and SOCKS5, for the whole browser and for one context. Many machines reach the web in no other way.
3. **A way to follow V8.** The version is pinned, and holes in V8 become public every few weeks. A script should fetch the next one, build it and run all checks.
4. **The shared tests for DOM and CSS.** First the numbers, then the group that fails most.
5. **HTTP/2.** Pages with a hundred small files load faster, and a few servers want nothing else. Blood's `pkg/http` has the frames and the compression of headers.
6. **Events of animations.** Pictures show where an animation ends. A page that waits for `animationend` or `transitionend` waits forever.
7. **Scripts that were compiled before.** V8 can keep what it made of a script, and a profile has a place for it. A large application would open faster the second time.
8. **The rest of painting.** Screenshots and canvases work. Missing are filters (`filter` in style sheets and of a canvas), AVIF images, and in a PDF the letters as shapes, headers and footers.
9. **Layout of what changed.** Every change lays the whole page out again. The app of the [benchmarks](benchmarks.md) takes nearly twice as long as in Lightpanda, and this is the first suspect.
10. **Smaller pages.** Ten large pages take 86 MB, and less than half of that in Lightpanda. Find out what of it is styles and boxes that nobody has asked for yet.
11. **A debugger.** V8 has one, and `Debugger` is what is missing of the protocol for it.

## Later

- HTTP/3, certificates of clients, WebDriver, and a build for Windows.
- A process for each site. The sandbox keeps a page away from the machine, and a tab that runs into a mistake in the Blood part falls alone, but all tabs still share one process.
- Style sheets of other sites sealed like scripts and pictures. Their text still passes through JavaScript that a hostile page can listen to.
- The `sandbox` attribute of iframes. Scripts of a frame of the same origin stop once the page around it reaches into the frame.
- Some large sites render only in part, see the table in [benchmarks.md](benchmarks.md).
- Transactions of IndexedDB lock a database within one page only. Two pages that write the same record at the same moment can each see their own value until one of them is loaded again.
- `Tracing` and `HeapProfiler`, `Temporal`, and JSPI for WebAssembly.
- WebGL, audio and video.

## Not planned

Getting past bot checks, such as Cloudflare's, or hiding that the browser is automated. Such sites show the check and not the page.
