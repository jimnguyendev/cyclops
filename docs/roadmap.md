# Roadmap

What is missing, roughly in the order it will be done. Numbers are from 2026-12-25.

The browser is built like an operating system: first what isolates and schedules, then what draws, then the long tail. A tab that hangs hurts more than a rare feature that is missing.

## Next

1. **A compiler to machine code.** Code that computes for long is several times slower than in V8. For a while this page said that Blood cannot run memory a program has just written. It can: an `extern service` reaches `mmap`, and an operation marked `@indirect` calls an address. A loop written that way ran 25 times faster than in the interpreter. It would be the first part of Cyclops that Blood's checks do not cover, so it has to stay small.
2. **Pages that compute for a minute.** Some news sites keep the interpreter busy for that long, and `--timeout` stops them late. Applications that derive a key in JavaScript (PBKDF2 over SHA-256, tens of thousands of rounds) hold up their own page for 20 seconds and more.
3. **Events of animations.** Pictures show where an animation ends. A page that waits for `animationend` or `transitionend` waits forever.
4. **The rest of painting.** Screenshots and canvases work. Missing are filters (`filter` in style sheets and of a canvas), AVIF images, and in a PDF the letters as shapes, headers and footers.
5. **Less memory per page.** A blank tab takes 7 MB. All of it is the page's own copy of the heap that the prelude leaves behind, and what its thread holds on to. The descriptions of the prelude's functions could be shared as its bytecode is, and objects could be smaller.
6. **Layout of what changed.** Every change lays the whole page out again.

## Later

- HTTP/2 and HTTP/3.
- Workers on threads of their own. They have their own machines now, but take turns with the page.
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

## Not planned

Getting past bot checks, such as Cloudflare's, or hiding that the browser is automated. Such sites show the check and not the page.
