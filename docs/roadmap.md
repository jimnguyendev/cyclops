# Roadmap

What is missing, roughly in the order it will be done. Numbers are from 2026-12-24.

## Pages

- Some large sites still render only in part, see the table in [benchmarks.md](benchmarks.md).
- Sites behind a bot check, such as Cloudflare's, show the check and not the page. Cyclops does not try to get past it.
- `document.open`, `document.close`, and comments outside `<html>`.
- WebAssembly, WebGL, audio and video are not there. `canvas` draws in two dimensions only.
- Direct `eval` does not see the local variables around it.

## Speed

- There is no compiler to machine code. Code that computes for a long time is several times slower than in V8.
- Creating many small objects costs two to three times what V8's interpreter needs.
- The prelude runs again for every page, and every page keeps its own copy of the bytecode. Sharing the bytecode and starting from a finished heap would save most of the 10 ms and 8 MB a page costs now.
- Every change lays the whole page out again. Only the part that changed would do.

## Network

- HTTP/2 and HTTP/3.
- TLS 1.2, which some servers still need.
- The TLS package of Blood speaks TLS 1.3 only and has not been audited.

## Protocol

- Screenshots and PDF.
- `Tracing`, `Profiler` and `HeapProfiler`.
