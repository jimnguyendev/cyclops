# Roadmap

What is missing, roughly in the order it will be done. Numbers are from 2026-12-24.

The browser is built like an operating system: first what isolates and schedules, then what draws, then the long tail. A tab that hangs hurts more than a rare feature that is missing.

## Next

1. **A machine of its own for every worker.** A worker runs in the page's machine today, and only its declared variables are its own. What it assigns without declaring, or through `this`, lands in the page. Large applications name their parts that way and then mistake the page for a worker. Frames of other origins have machines of their own already; workers should use the same way.
2. **Pages that compute for a minute.** Some news sites keep the interpreter busy for that long, and `--timeout` stops them late.
3. **The rest of painting.** Screenshots and canvases work. Missing are filters (`filter` in style sheets and of a canvas), AVIF images, and in a PDF the letters as shapes, headers and footers.
4. **Less memory per page.** A blank tab takes 7 MB. All of it is the page's own copy of the heap that the prelude leaves behind, and what its thread holds on to. The descriptions of the prelude's functions could be shared as its bytecode is, and objects could be smaller.
5. **Layout of what changed.** Every change lays the whole page out again.

## Later

- HTTP/2 and HTTP/3.
- The `sandbox` attribute of iframes. Scripts of a frame of the same origin stop once the page around it reaches into the frame.
- Some large sites render only in part, see the table in [benchmarks.md](benchmarks.md).
- Transactions of IndexedDB lock a database within one page only. Two pages that write the same record at the same moment can each see their own value until one of them is loaded again.
- `Tracing`, `Profiler` and `HeapProfiler`.
- WebGL, audio and video.
- Memory of a WebAssembly module is given back when the page goes, not when the module is no longer used.
- An element that is gone leaves about 200 bytes behind, because its number is not used again. A page that makes and drops millions of them grows.
- Creating many small objects costs two to three times what V8's interpreter needs.

## Waiting for Blood

- **TLS 1.2.** Some servers offer nothing newer, and some hang up on the greeting that Blood's TLS package sends. The package speaks TLS 1.3 only and has not been audited.
- **A compiler to machine code.** Blood 0.0.21 has no way to run memory that a program has just written. Until then, code that computes for a long time is several times slower than in V8.

## Not planned

Getting past bot checks, such as Cloudflare's, or hiding that the browser is automated. Such sites show the check and not the page.
