# Roadmap

What is missing, roughly in the order it will be done. Numbers are from 2026-12-25.

The browser is built like an operating system: first what isolates and schedules, then what draws, then the long tail. A tab that hangs hurts more than a rare feature that is missing.

## Next

1. **Scripts that were compiled before.** V8 can keep what it made of a script, and a profile has a place for it. A large application would open faster the second time.
2. **Less memory for pages with many pictures.** Large buffers of a page and its workers stay in memory while nothing runs. The last builds with the old engine put them into a file.
3. **Events of animations.** Pictures show where an animation ends. A page that waits for `animationend` or `transitionend` waits forever.
4. **The rest of painting.** Screenshots and canvases work. Missing are filters (`filter` in style sheets and of a canvas), AVIF images, and in a PDF the letters as shapes, headers and footers.
5. **A debugger.** V8 has one, and `Debugger` is what is missing of the protocol for it.
6. **Layout of what changed.** Every change lays the whole page out again.

## Later

- HTTP/2 and HTTP/3.
- The `sandbox` attribute of iframes. Scripts of a frame of the same origin stop once the page around it reaches into the frame.
- Some large sites render only in part, see the table in [benchmarks.md](benchmarks.md).
- Transactions of IndexedDB lock a database within one page only. Two pages that write the same record at the same moment can each see their own value until one of them is loaded again.
- `Tracing` and `HeapProfiler`, `Temporal`, and JSPI for WebAssembly.
- WebGL, audio and video.

## Waiting for Blood

- **TLS 1.2.** Some servers offer nothing newer, and some hang up on the greeting that Blood's TLS package sends. The package speaks TLS 1.3 only and has not been audited.

## Not planned

Getting past bot checks, such as Cloudflare's, or hiding that the browser is automated. Such sites show the check and not the page.
