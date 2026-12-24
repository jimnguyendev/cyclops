# Roadmap

What is missing, roughly in the order it will be done. Numbers are from 2026-12-24.

The browser is built like an operating system: first what isolates and schedules, then what draws, then the long tail. A tab that hangs hurts more than a rare feature that is missing.

## Next

1. **Painting.** Cyclops knows where boxes are and never draws them, so there are no screenshots and no PDF. This needs a TrueType reader, a rasterizer, and image decoders. Real fonts will also make the boxes themselves exact.
2. **Less work per page.** The prelude runs again for every page, and every page keeps its own copy of the bytecode. Sharing the bytecode and starting from a finished heap would save most of the 10 ms and 8 MB a page costs now. Threads have made this worse by about 1.5 MB a tab.
3. **Layout of what changed.** Every change lays the whole page out again.

## Later

- HTTP/2 and HTTP/3.
- The `sandbox` attribute of iframes. Scripts of a frame of the same origin stop once the page around it reaches into the frame.
- Some large sites render only in part, see the table in [benchmarks.md](benchmarks.md).
- `Tracing`, `Profiler` and `HeapProfiler`.
- WebGL, audio and video.
- Memory of a WebAssembly module is given back when the page goes, not when the module is no longer used.
- Creating many small objects costs two to three times what V8's interpreter needs.

## Waiting for Blood

- **TLS 1.2.** Some servers offer nothing newer, and some hang up on the greeting that Blood's TLS package sends. The package speaks TLS 1.3 only and has not been audited.
- **A compiler to machine code.** Blood 0.0.21 has no way to run memory that a program has just written. Until then, code that computes for a long time is several times slower than in V8.

## Not planned

Getting past bot checks, such as Cloudflare's, or hiding that the browser is automated. Such sites show the check and not the page.
