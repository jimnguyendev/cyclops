# A tour of the browser

Each section is one part of Cyclops, in the order a page meets them. Read the source file next to it; the comments explain the decisions. Every section ends with something to try, and all of it can be checked with a test or with Node.

```
address -> request -> bytes -> HTML parser -> tree -> scripts -> changed tree -> answer
```

## 1. Addresses

`src/url/url.blood`

`resolve` turns `../a.js` into a full address, starting from the page that is open. A browser does this for every `src` and `href`.

Try: write a test for `resolve("//cdn.example/x", ...)` before reading how it is handled.

## 2. The network

`src/net/network.blood`, `http.blood`, `cookies.blood`, `websocket.blood`, `addresses.blood`

HTTP/1.1 is text: a few header lines out, header lines and a body back. A body ends in one of three ways: after `Content-Length` bytes, after the last chunk, or when the server hangs up. `http.blood` decides which.

One loop serves every connection of a tab. It asks the system which sockets are ready and never waits for a single one.

A connection between two requests belongs to nobody. It goes into the shared `commons.blood`, and the next page that wants the same server gets it, on whichever thread it runs. Before that, every new tab paid 240 ms for a greeting that another tab had already done.

A page from the network must not be sent on to a `file:` address. Without that rule a website could read files on the machine.

With `--block-private-networks` a page cannot reach the machine or its neighbours either. The check looks at the address of the connection and not at the name in the URL: `localhost`, `2130706433`, `[::ffff:127.0.0.1]` and any name whose owner points it at 127.0.0.1 are the same place. Every connection starts in `Network.dial`, so one check there covers pages, redirects and WebSockets.

## 3. The tree

`src/dom/dom.blood`

The document is a `Vec<Node>`. Nodes refer to each other by index. This suits Blood's ownership: one owner has the whole tree, and parents and children do not own each other.

`Document.changes` goes up with every change. Answers that depend on the tree, such as live lists and computed styles, are kept until it moves. `child_at` remembers where the last lookup ended, so a script that reads `children[0]`, `children[1]`, … does not count from the front each time.

Try: remove the remembered place from `child_at` and time a script that reverses 2,000 rows.

## 4. HTML

`src/html/html.blood`

Broken HTML still has to become a tree. A new `<p>` closes the one before it. The content of `<script>` is raw text up to `</script>`. A `<tr>` straight inside a `<table>` gets a `<tbody>`.

The test `a truncated page never traps` cuts a page at every byte and parses each piece. That is a cheap way to find input that breaks a parser.

## 5. Selectors

`src/css/selector.blood`

`div > p.a` is matched from right to left: find `p.a`, then look at its parent. Most elements are ruled out by the first step.

`rules.blood` cuts a style sheet into rules. It only looks for braces, semicolons and quotes; what a rule says is read when it first applies to something.

## 6. Style and layout

`src/layout`

A page asks how wide an element is, and the answer needs every rule and every box around it. `styles.blood` finds the rules: it looks them up by the id, class or tag of their last part, so most are never tried. Elements with the same rules share one table of declarations. `values.blood` works out `inherit`, `var()` and lengths. `layout.blood` stacks blocks, wraps text and shares out rows of flex and grid.

Two ideas make it fast enough:

- Each node remembers when something last changed that could give it other rules. After a change, only the elements near it are matched again.
- A flex container lays out its items once to measure them and again to place them. Nested ten deep, that is a thousand times. Each box therefore remembers the space it was given and what came of it.

The widths of letters are tables taken from the usual fonts, so words are as wide as in Chrome even on a machine without fonts.

Painting comes last, and only if somebody wants a picture. `scene.blood` walks the boxes in the order of Appendix E of CSS 2.1: backgrounds, then floats, then text, and everything with a `z-index` in its turn. `src/paint` knows nothing of pages. It turns every shape, a letter as well as a rounded corner, into lines, works out how much of each pixel they cover, and lays colour over the canvas by that much. `path.blood` is the place to begin.

Images are read by code of our own too, one file for each format. The three `webp` files show the two ways to make a picture small. `webp_lossless.blood` keeps every pixel: it guesses each from its neighbours and writes down how far off the guess was. `webp_lossy.blood` is one frame of a VP8 film: it guesses whole blocks, keeps the rough part of what is left, and smooths the seams. An image comes from strangers, so `tools/images.mjs`, and `tools/fonts.mjs` for fonts, damages the samples at random and sees whether the browser lives.

A font is a small program. `font.blood` reads the usual kind, whose outlines are curves of the second degree, and `cff.blood` runs the little stack machine that the PostScript kind is written for. One file can hold every weight between thin and black: `vary.blood` moves the points of the outline by what the axes ask for. `shaping.blood` puts "fi" into one glyph and moves "A" closer to "V". Pages send fonts packed. `woff.blood` unpacks them, and most of the work is brotli, in `src/packing`, which comes with a dictionary of 122,784 bytes that begins with "time", "down" and "life". A page's own fonts are fetched only when a script or a picture asks for them.

The page in a frame of another origin is a tab of its own. For a picture, the page around it asks that tab to paint itself and lays the answer where the frame is.

A PDF needs two more things. `sheets.blood` cuts the page where no line of text is hurt, and `src/paint/pdf.blood` writes the file: numbered objects, and a table that says where each begins. A sheet is a picture under text that is not shown, the way scanned books are made searchable.

`clips.blood` cuts a drawing along any outline, for `clipPath` and `clip-path: url(#id)`. `frames.blood` reads `@keyframes`: nothing moves here, so an element is shown the way its animation leaves it. Many pages start with everything transparent and fade it in, and without this they would be empty.

A `canvas` uses the same painter. `57_canvas.js` keeps the state that a page sets, `native_canvas.blood` takes a path as one list of numbers, and `blend.blood` lays the paint. A canvas writes at once and cannot wait for a font to be read from disk, which only the browser around the page may do. So the browser looks into every script that arrives, and reads the plain fonts before it runs one that mentions `getContext`.

This part was JavaScript at first, in the prelude. It took 80 to 90 % of the time on large pages. The old version was kept until both agreed on every box of 300 random pages.

Try: switch the memory in `Layout.block` off and time a page with deeply nested flex boxes.

## 7. JavaScript

`src/js`

1. `lexer.blood` turns text into tokens and `parser.blood` turns tokens into a syntax tree (`ast.blood`). `early.blood` reports the errors that must show before anything runs.
2. `compiler.blood` and `compile_expr.blood` turn the tree into instructions for a stack machine (`ops.blood`).
3. `fuse.blood` joins instructions that often follow each other, such as "read a variable, read a number, add".
4. `simple.blood` runs the instructions that need only the stack. `interp.blood` runs all the others.
   `compile_eval.blood` is for direct `eval`, whose code sees the variables around the call: the compiler notes which ones are visible at that place.
5. `shapes.blood` stores objects. Two objects with the same names in the same order share one list of names, so a lookup that worked once can be repeated without searching.
6. `gc.blood` finds what nobody can reach any more.

Values, objects and strings live in vectors of the machine and refer to each other by number. A closure keeps the variables it uses in cells; all other variables stay on the stack.

`tools/fuzz_js.mjs` writes random programs and compares the results with Node. It found more mistakes than all the hand-written tests together.

Try: run `node tools/fuzz_js.mjs` after changing one operator in `calculate_other` and see how it reports the difference.

### Machine code

`src/js/hot.blood`, `grow.blood` and what begins with `grow_`, `src/machine`

A piece of code that runs often becomes machine code. `grow.blood` follows the bytecode from where it is hot, one straight run after the other, and knows on the way what kind of value is in each place. Where it does not know, it asks once and remembers the answer (`ask.blood`). So the same bytecode can be there several times, each for other kinds of values. This is lazy basic block versioning, by Maxime Chevalier-Boisvert and Marc Feeley (2015).

If an answer is one that never came before, the code stops, puts all values back where the interpreter expects them (`saved.blood`), and the interpreter goes on. Short functions are copied to where they are called. For others there is a real call, see `far.blood`.

This is the only part that Blood's checks do not cover. So it has more tests than any other: `tools/fuzz_loops.mjs` writes programs full of loops, exceptions and changing types and compares with Node. `cyclops js --eager` compiles everything at once, and `--cramped` leaves so little room that code is thrown away all the time. `--machine` prints what was made and why it stopped.

### Memory at rest

`src/js/memory.blood`, `shelf.blood`, `attic.blood`, `src/page/drawer.blood`

When a page has nothing to do, garbage is collected and the lists of the heap give back their free ends. The text of its scripts goes into a file without a name, and is read from there when somebody needs it. The bodies that a client may ask for with `Network.getResponseBody` lie in such a file from the start.

The memory of a WebAssembly program can only grow, and a worker that has packed a picture keeps hundreds of megabytes for the next one. When nothing has run in a page or a worker for 20 seconds, its large buffers go into such files too. The next task gets them back before it begins, which takes about a tenth of a second for 600 MB. This needs a folder on a real disk: the one of `--profile-dir`, or `/tmp`. The file loses its name as soon as it is open and only this user could read it, but while a worker sleeps its bytes, parts of pictures for example, are on that disk. A page that wakes its workers soon after has to wait twice as long the next time, up to an hour, so that the disk is not written to all the time.

Try: `cyclops js --machine tools/loops/far.js`, then `node tools/files.mjs`.

## 8. The prelude

`src/js/prelude`

Much of a browser is easier to write in JavaScript than in Blood: `Array.prototype.map`, events, `fetch`, form controls, IndexedDB. These files run in every page before its first script. They get an object `host` with raw functions of the engine, which the page never sees.

The prelude is 600 KB. Compiling it for every page took two thirds of the time a page needed to start. So the build runs it once and keeps what came out of it in the program: the bytecode as constant tables, which all pages read and nobody copies, and the heap as text, which a new page unpacks (`image.blood`). A page starts in 3 to 4 ms instead of 9. V8 calls the same idea a startup snapshot. It works only if the prelude never looks at the page while it starts, and a test makes sure of that.

## 9. A page

`src/page/tab.blood`, `src/load.blood`

Scripts run in the order of the document, then come `DOMContentLoaded` and `load`. An error ends one script and not the page.

For `cyclops fetch` the page has a clock of its own. When nothing is left to do but wait for a timer, the clock jumps to it. A page that waits five seconds is done at once. With `cyclops serve` the clock follows real time.

## 10. The debugger's protocol

`src/cdp`

The Chrome DevTools Protocol is JSON over a WebSocket. A client sends `{"id":1,"method":"Runtime.evaluate",...}` and gets an answer with the same `id`. Events have no `id`.

Puppeteer and Playwright both speak it, but not in the same way: Playwright attaches to a "tab" around each page and expects events in a certain order. `browser.blood` keeps those sessions, `commands.blood` answers, `events.blood` tells. A frame of another origin is a target of its own with its own JavaScript machine, see `frames.blood` and `72_frames.js` in the prelude.

A worker is such a tab too, one without a document. `workers.blood` hires it when a page asks, and `74_workers.js` holds both ends of the line between them: messages cross as bytes. The bytes of a picture are copied once on the way, and not at all if the page gives them away (`transfer`). At first a worker ran in the machine of its page, and what it assigned without declaring turned up there. A machine for each costs 6 MB and 7 ms.

`importScripts` is the one call in a worker that has to stop in the middle of a script until the network has answered, while the thread has other tabs to run. The interpreter keeps its calls in lists of its own and not on the stack of the machine, so `park.blood` can lay these lists aside, let the answer in, and put them back. Messages that come meanwhile wait in their order.

## 11. The kernel

`src/cdp/kernel.blood`, `house.blood`, `server.blood`

At first one thread did everything. A script that computed for five seconds held up every other tab for five seconds.

Now a tab lives in a house: a `Browser` of its own on its own thread, with the frames of the page and the windows it opens. What can reach each other directly lives together, and all else goes through messages. The kernel in front never runs a script, so it always has time. It keeps the clients, knows which houses there are, and sends each command on. It does not have to search: the number in the name of a tab or a session says which house it is in.

| | One thread | Houses |
| --- | ---: | ---: |
| Longest wait of a quiet tab while another computes for 4 s | 4,900 ms | 0.3 ms |
| Memory of ten large pages | 158 MB | 173 MB |

What all pages share is in `src/net/commons.blood` under one lock: cookies, `localStorage`, idle connections. A page keeps a copy of its cookies, and the jar has a counter. Before a page runs, its house compares the counter and fetches a new copy if it has moved. The first version sent messages about changed cookies instead, and one of the ways to change a cookie was forgotten.

Try: `node tools/houses.mjs`, then set `MAX_HOUSES` to 1 and see which cases fail.

## 12. What stays

`src/net/profile.blood`, `src/js/prelude/66_indexeddb.js`, `59_packing.js`

Cookies, `localStorage` and databases outlive a page, and with `--profile-dir` the browser. They are kept as logs: a file only ever gets longer, by one entry for each thing that happened. To know what there is now, play the log from its start. A program that is killed while it writes leaves half an entry at the end. The next one sees that the checksum is wrong and cuts it off. Nothing else needs repair. When a log says much more than there is, it is written anew into a second file, which then takes the place of the first.

A database lives in the memory of the pages that use it. When a transaction commits, the page sends its changes as one piece of bytes. The browser adds them to the log and passes them to the other pages of the origin, without knowing what they mean. The page that opens the database next gets the whole log and plays it. That is why IndexedDB needs no second implementation in Blood, and why a value is stored as bytes: playing a log of thousands of records would be slow if each one had to become an object.

| 5,000 records with an index | In the page only | With a log |
| --- | ---: | ---: |
| Write them in one transaction | 285 ms | 480 ms |
| Read all | 58 ms | 87 ms |
| Open again after a reload | lost | 109 ms |

Try: `node tools/profiles.mjs`, then let `whole` in `profile.blood` ignore the checksum and see what the killed browser leaves.
