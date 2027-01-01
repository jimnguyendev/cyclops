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

`src/net/network.blood`, `http.blood`, `cookies.blood`, `websocket.blood`, `addresses.blood`, `tls12.blood`, `proxy.blood`, `http2.blood`, `hpack.blood`, `carrier.blood`

HTTP/1.1 is text: a few header lines out, header lines and a body back. A body ends in one of three ways: after `Content-Length` bytes, after the last chunk, or when the server hangs up. `http.blood` decides which.

One loop serves every connection of a tab. It asks the system which sockets are ready and never waits for a single one.

A connection between two requests belongs to nobody. It goes into the shared `commons.blood`, and the next page that wants the same server gets it, on whichever thread it runs. Before that, every new tab paid 240 ms for a greeting that another tab had already done.

A single `tls.Unaudited` provider in `main` owns the TLS 1.3 connections shared across tabs. Some servers know nothing newer than 1.2, and `tls12.blood` is for them. It has fewer than 500 lines, because the hard parts are borrowed: hashes, AES-GCM, curves and certificates. What is left is the order of the messages and how both sides make the same keys. A server is asked for 1.3 first, and once more for 1.2 if it refuses. That opens a door: somebody in between could throw away the first greeting so that both use the older one. A server that knows 1.3 therefore writes `DOWNGRD` into its random number when it answers in 1.2, and the client hangs up when it reads that.

Some machines reach the web only through a proxy. A plain address goes to it as a request that names the whole address. For `https` it is asked to join two wires, and after its `200` the greeting of TLS goes through as if nobody stood in between. `proxy.blood` has both that and SOCKS5, which says the same in fewer bytes. Which proxy it is belongs to the name of a connection, so that a context never gets a wire that another one has opened elsewhere.

Try: take the check for `DOWNGRD` out and run `node tools/tls.mjs`.

### Many answers on one wire

`src/net/http2.blood`, `hpack.blood`, `carrier.blood`

With HTTP/1.1 a wire carries one answer at a time. A page with a hundred small files opens six and waits on each of them. HTTP/2 cuts everything into frames with a number on them, so that a hundred answers can come mixed on one wire. Which of the two is spoken gets settled in the greeting of TLS: we offer both, the server picks.

`http2.blood` never touches a socket. Bytes go in, and out come news: a head for request 5, a piece of a body for request 9. That makes it easy to test with random frames. `hpack.blood` packs the headers. Both sides keep a list of those that were sent before, and a header that comes again is a number.

The rest of the browser hardly knows. Such a wire is a connection without a request (`carrier.blood`), and every request on it is a connection without a socket. Redirects, cookies, the cache and streams run through the same code as before.

Most of the lines are there for servers that mean harm. A few bytes of packed headers can unfold into megabytes. A head can go on in one more frame, for ever. A server can ask for an answer to each of a million pings and never read one. So everything that a server can make grow has a limit, and they stand together at the top of `http2.blood`.

A disconnect can happen after the server acts on a request. Cyclops therefore reports an interrupted POST without replaying it. When an HTTP/2 stream or a reused HTTP/1.1 connection closes before an answer, Cyclops can retry GET, HEAD, OPTIONS or a preflight once. Explicit HTTP/2 refusals have separate handling. A server can use `REFUSED_STREAM` or the last processed stream ID in `GOAWAY` to say which requests it never processed.

Try: `node tools/http2.mjs --measure`. Then set `MOST_QUIET` to a billion and run it without `--measure`.

### Who may see the answer

`src/net/origins.blood`

A page may send a request anywhere, but it may read only what comes from its own origin, unless the other server allows more. Nearly all of the web's security hangs on this rule, and it is easy to get almost right. The first version looked at the address that a script had asked for. A page could ask its own server, which sent the browser on to another one, and then read that answer. So `Request.cross` decides anew at every hop.

The second trap is that not everything is refused. A picture of another site is shown, and its rules apply. The page just cannot look at them: `is_opaque` travels with the answer, a canvas that such a picture was drawn on cannot be read any more, and `cssRules` of such a sheet throws.

The third trap is ours alone. Much of this browser is JavaScript that lives beside the scripts of the page (see [The prelude](#8-the-prelude)), and both use the same `JSON.stringify`. A page can put its own function there. Then it reads what the browser's scripts read, and changes what they ask for: a request that says `"mode":"no-cors"` says something else when it arrives. For a while the prelude decided who was asking, and that was worth nothing.

So the Blood side believes no word of it (`src/page/asked.blood`). The origin is that of the address which the browser itself has loaded. Forbidden headers go out here, and the server is asked for permission here. What a page may use but not read comes to it sealed: an object without properties, made by V8, that only native functions can open (`cyv8_seal` in `src/v8/value.c`). A script of another site goes from the network to the compiler in such an envelope, and a picture to the painter. If that script fails, the error is written down before the page can catch it, and the page hears "Script error."

Try: let `cross` answer `true` at its beginning and run `node tools/origins.mjs`. Then look at what the case "a page that has rewritten the language" does.

A page from the network must not be sent on to a `file:` address. Without that rule a website could read files on the machine.

With `--block-private-networks` a page cannot reach the machine or its neighbours either. The check looks at the address of the connection and not at the name in the URL: `localhost`, `2130706433`, `[::ffff:127.0.0.1]` and any name whose owner points it at 127.0.0.1 are the same place. Every connection starts in `Network.dial`, so one check there covers pages, redirects and WebSockets.

### A fence around everything

`src/fence.blood`, `src/v8/fence.c`

All of this holds as long as the browser does what it was written to do. V8 turns scripts of strangers into machine code, and now and then somebody finds a hole in it. Then the page can do whatever the process may do. So the process gives up what it does not need, before it loads anything: writing outside its folders, starting programs, looking into other programs.

On macOS that is a list of rules, handed to the system in one call. Linux takes two steps. Landlock is told which folders may be written and closes the rest. seccomp is a small program in the kernel that sees the number of every call and answers "not permitted" to those that a browser never makes. Neither can be undone, not even by us, and that shapes the code around it. The file for a screenshot is opened before the page is loaded, because afterwards nothing can be made there.

Three ways out are easy to forget. Before version 3 Landlock lets a program empty a file that it opens to read, so seccomp looks at that. A socket file like Docker's leads to a program that starts others for whoever asks. And a process can type into its own terminal, which runs what was typed when the browser ends. All three are closed.

Reading is harder than writing. A client may upload any file, so `serve` cannot close everything. What it can close is where secrets lie: names in the home that begin with a dot, and what programs keep about the user. Seatbelt takes this as it is said, "all but these". Landlock knows no "but". `allow_around` walks from `/` to the home and names every neighbour of a closed place, one by one.

One surprise came from macOS. Which certificates a user trusts is known to a service, and the same service hands out the user's passwords. So nobody behind the fence may talk to it. The program starts itself a second time before the fence goes up (`src/net/trust.c`). That one asks, writes the list down and is gone.

Try: take `SYS_execve` out of the list in `fence.c`, or `(deny process-exec*)` on macOS, and run `node tools/sandbox.mjs`.

## 3. The tree

`src/dom/dom.blood`

The document is a `Vec<Node>`. Nodes refer to each other by index. This suits Blood's ownership: one owner has the whole tree, and parents and children do not own each other.

`Document.changes` goes up with every change. Answers that depend on the tree, such as live lists and computed styles, are kept until it moves. `child_at` remembers where the last lookup ended, so a script that reads `children[0]`, `children[1]`, … does not count from the front each time. When a child comes or goes, the remembered place moves along with it.

Try: remove the remembered place from `child_at` and time a script that reverses 2,000 rows.

## 4. HTML

`src/html/html.blood`

Broken HTML still has to become a tree. A new `<p>` closes the one before it. The content of `<script>` is raw text up to `</script>`. A `<tr>` straight inside a `<table>` gets a `<tbody>`.

The test `a truncated page never traps` cuts a page at every byte and parses each piece. That is a cheap way to find input that breaks a parser.

`src/encodings`

Not every page is UTF-8. What a page is written in stands in its first bytes, in a header or in a `<meta>`, and `content.blood` in `src/page` looks for it in that order. Everything is turned into UTF-8 at the door, so nothing further in knows of other encodings. The way back is needed too: a form in a Japanese page sends its text in the encoding of the page.

## 5. Selectors

`src/css/selector.blood`

`div > p.a` is matched from right to left: find `p.a`, then look at its parent. Most elements are ruled out by the first step.

`rules.blood` cuts a style sheet into rules. It only looks for braces, semicolons and quotes; what a rule says is read when it first applies to something.

## 6. Style and layout

`src/layout`

A page asks how wide an element is, and the answer needs every rule and every box around it. `styles.blood` finds the rules: it looks them up by the id, class or tag of their last part, so most are never tried. Elements with the same rules share one table of declarations. `values.blood` works out `inherit`, `var()` and lengths. `layout.blood` stacks blocks, wraps text and shares out rows of flex and grid.

Three ideas make it fast enough:

- Each node remembers when something last changed that could give it other rules. After a change, only the elements near it are matched again.
- A flex container lays out its items once to measure them and again to place them. Nested ten deep, that is a thousand times. Each box therefore remembers the space it was given and what came of it.
- A chat gets one message, and hundreds of others stay as they are. A block that has not changed, and is given the same space as last time, is moved to its new place with everything in it. `keep.blood` decides which blocks may be kept. Those that look beyond themselves, such as sticky ones, are always laid out again. `tools/relayout.mjs` changes random pages step by step and compares every box with a layout made from the start.

Hebrew and Arabic run to the left, and numbers and English words within them to the right. `lines.blood` fills a line from the left like any other, and when it is full `src/paint/bidi.blood` says in which order its parts stand on paper, by the rules of Unicode. Everything else in the layout thinks in left and right: where text runs to the left, blocks, columns and markers are put at the mirrored place. `margin-inline-start` is kept as two values, one for each direction, because a rule is read long before anybody knows to which elements it applies. Arabic letters take one of four shapes, by their neighbours.

The widths of letters are tables taken from the usual fonts, so words are as wide as in Chrome even on a machine without fonts.

Painting comes last, and only if somebody wants a picture. `scene.blood` walks the boxes in the order of Appendix E of CSS 2.1: backgrounds, then floats, then text, and everything with a `z-index` in its turn. `src/paint` knows nothing of pages. It turns every shape, a letter as well as a rounded corner, into lines, works out how much of each pixel they cover, and lays colour over the canvas by that much. `path.blood` is the place to begin.

A click goes the same way backwards. `hits.blood` walks the page as painting does and takes what would be painted last at that point. It once had a way of its own that knew nothing of `overflow: hidden`. Then a list at the left of a page could not be clicked, because boxes that nobody saw hung over it from the right. The layout knows the box of an `svg` and nothing inside. `shapes.blood` finds the shapes when a click or a script wants to know where they are, from the outlines that are painted.

Images are read by code of our own too, one file for each format. The three `webp` files show the two ways to make a picture small. `webp_lossless.blood` keeps every pixel: it guesses each from its neighbours and writes down how far off the guess was. `webp_lossy.blood` is one frame of a VP8 film: it guesses whole blocks, keeps the rough part of what is left, and smooths the seams. An image comes from strangers, so `tools/images.mjs`, and `tools/fonts.mjs` for fonts, damages the samples at random and sees whether the browser lives.

A font is a small program. `font.blood` reads the usual kind, whose outlines are curves of the second degree, and `cff.blood` runs the little stack machine that the PostScript kind is written for. One file can hold every weight between thin and black: `vary.blood` moves the points of the outline by what the axes ask for. `shaping.blood` puts "fi" into one glyph and moves "A" closer to "V". Pages send fonts packed. `woff.blood` unpacks them, and most of the work is brotli, in `src/packing`, which comes with a dictionary of 122,784 bytes that begins with "time", "down" and "life". A page's own fonts are fetched only when a script or a picture asks for them. The emoji of a Mac are pictures in a file of 190 MB; `emoji.blood` finds them by the names in the font and reads only those that a page shows.

The page in a frame of another origin is a tab of its own. For a picture, the page around it asks that tab to paint itself and lays the answer where the frame is. A frame of the same origin is a second document in the same machine as soon as one of the two reaches for the other, with a layout of its own that is swapped in when somebody asks for a place in it. To a debugger both are frames; `near.blood` has the names and the events of the second kind.

A PDF needs two more things. `sheets.blood` cuts the page where no line of text is hurt, and `src/paint/pdf.blood` writes the file: numbered objects, and a table that says where each begins. Text goes in as text: `book.blood` cuts each font down to the letters that the page uses and puts it into the file, with a table that says which letter each shape stands for, so that the text can be copied out. A sheet with something that cannot be written that way, such as emoji or a filter, is a picture under text that is not shown, the way scanned books are made searchable.

Chrome ignores `break-before: left` and `right`. Cyclops puts in a blank sheet where the standard asks for one, so that a chapter begins on the side it wants.

`clips.blood` cuts a drawing along any outline, for `clipPath` and `clip-path: url(#id)`. `frames.blood` reads `@keyframes` and says how an animation leaves an element. That is what the command line and MCP show: many pages start with everything transparent and fade it in, and would be empty otherwise. With `cyclops serve` an element is shown where it is at the moment. `58_motions.js` works out the value and hands it over as a sample, and only what is inside that element is laid out again. A page may still wait for `transitionend` before it takes a menu away. `motions.blood` notices which elements have changed their rules since the last look, and the prelude sets a timer for each event. The hard part is when to look: a page that sets a class and reads `offsetWidth` wants the values before and after to count as two.

In a drawing a `use` can name a group with a hundred others that do the same, and after five such steps a few lines of text are ten billion shapes. `effort.blood` therefore counts what copies cost, by the shape and by the pixel, and leaves out the rest when a limit is reached. It looks at no clock, so a page always comes out the same. Shapes that the page itself holds are never left out.

A `canvas` uses the same painter. `57_canvas.js` keeps the state that a page sets, `native_canvas.blood` takes a path as one list of numbers, and `blend.blood` lays the paint. A canvas writes at once and cannot wait for a font to be read from disk, which only the browser around the page may do. So the browser looks into every script that arrives, and reads the plain fonts before it runs one that mentions `getContext`.

This part was JavaScript at first, in the prelude. It took 80 to 90 % of the time on large pages. The old version was kept until both agreed on every box of 300 random pages.

Try: switch the memory in `Layout.block` off and time a page with deeply nested flex boxes.

## 7. JavaScript

`src/v8`, `src/js`

V8 runs the scripts. It is a library in C++, and Blood can only call C, so `src/v8` stands between them. `v8.h` lists what we use of it, `page.c` opens and closes pages, `value.c` carries values across, and `host.c` has what only V8 knows, such as what a promise has come to.

Four things there are worth a look:

- **Scripts that wait.** `importScripts` in a worker has to stop in the middle of a script until the network has answered, while the thread has other tabs to run. V8 cannot lay a script aside. So every page has a stack of its own (`fiber.c`), and leaving a script means switching to another stack: a dozen registers are saved and a dozen others taken. V8 knows of one stack for each thread and stops the program when it finds itself elsewhere, so `page.c` has to tell it where it is before every garbage collection.
- **Scripts that do not end.** A second thread looks ten times a second whether a page has been running for more than 15 seconds and tells V8 to stop it (`watch.c`).
- **Scripts that come again.** A page of 3 MB of script keeps V8 busy for 150 ms, and the next page of the same site for as long again. V8 can write down what it made of a script and begin from there, which takes 45 ms. `code.c` keeps that in files. With a profile it does so the first time a script comes, else the second time, since most pages are opened once. V8 believes every byte of it, so somebody who could change such a file could run machine code. Hence the file has the whole text of the script in it, and is used only if every letter is the same, and the site too. It is written two seconds after the script has run, since it holds only functions that were called by then.

- **Nodes and their objects.** An element has two halves: the node in the tree of Blood, and the object that scripts see. Each keeps the other alive, and no garbage collector sees both. When a page has made much, `Vm.tidy` (`src/js/memory.blood`) looks at the trees that are not in the document, asks V8 which of their objects nobody else holds, and drops both halves.

Until version 0.6.0 there was an engine of our own here: a parser, a compiler to bytecode, an interpreter, a garbage collector, and a compiler to machine code by lazy basic block versioning. It passed 97% of test262 and taught a lot, and pages that compute took 3 to 19 times as long as in Node. It is in the tag `v0.6.0`, with the tour that goes through it.

`tools/fuzz_js.mjs` writes random programs and compares the results with Node. With V8 on both sides it now tests the way between V8 and Blood.

Try: let `before_collecting` in `page.c` do nothing and run `node tools/houses.mjs`.

### Memory at rest

`src/js/memory.blood`, `src/page/drawer.blood`, `src/v8/attic.c`, `src/v8/texts.c`

When a page has nothing to do, V8 is asked to collect garbage and to give memory back. The bodies that a client may ask for with `Network.getResponseBody` lie in a file without a name from the start.

V8 counts its own objects only. The pixels of a canvas and the memory of a WebAssembly program belong to small objects that look cheap to it, so `weigh` tells it what they really take. Without that it would wait far too long to look for garbage.

Some memory is not garbage and still of no use for now. A worker that packs pictures with WebAssembly takes hundreds of megabytes, and such a memory can only grow. When no script has run for 20 seconds, buffers of 4 MB and more are written into a file without a name, and the file is mapped to the place where they were. Scripts and machine code notice nothing: a page of memory that somebody reads comes from the file, and one that somebody writes becomes a copy in memory. The system knows which pages are such copies, and the next time only these are written. Without that a page that is woken every minute for a trifle would write hundreds of gigabytes in a day.

macOS adds a surprise to this. What was written into a file stays in memory until the system finds the time to put it on the disk, and with a file that has no name it finds the time very late. Five minutes after the buffers of a large page were written, 89 MB of them were still there. One `fsync` ends that.

Two more things lie in files because they are large and hardly ever read. V8 keeps the text of every script, as it compiles a function only when it is called. A large app has tens of megabytes of it, twice that with one letter that is not Latin, and again for every worker that runs the same script. Now they all share one file. And the database of a page is a log on the disk already, so a large one is mapped and not read, and all tabs that have it open share the memory.

Try: `node tools/leaks.mjs`, then without `weigh`. And `Cyclops.getMemory` before and after `HeapProfiler.collectGarbage`, which does not wait for the 20 seconds.

## 8. The prelude

`src/js/prelude`

Much of a browser is easier to write in JavaScript than in Blood: events, `fetch`, form controls, IndexedDB. These files run in every page before its first script. They get an object `host` with raw functions of the browser, which the page never sees.

The prelude is 600 KB, and running it takes 18 ms. So the build runs it once, V8 writes the whole page down as a snapshot, and the program carries that (`src/v8/image.c`, `src/js/image.blood`). A new page is a copy and is there after 2 ms. It works only if the prelude never looks at the page while it starts, and what differs from page to page comes later through a hook. The text of the prelude stays in the program, and all pages read it there (`cyv8_share`), or each would keep 600 KB of its own. `tools/dev.sh build` leaves this step out: then the first page runs the prelude, and the second one makes the snapshot.

Editors on the web hardly use what the browser does by itself. They listen for `beforeinput`, take the change as a wish and make it in their own way, or let the browser change the page and then read what it did. So what counts is the order of the events, the ranges they name, and where the caret is after each. `57_editing.js` does the keys, `execCommand`, lists, styles, pasting and undo for fields and for `contenteditable` alike. Undo records what really changed in the tree, whoever changed it, and plays it backwards.

Try: `node tools/writing.mjs`, whose answers come from Chrome. Then let `beforeinput` come after the change and see which editors of `tools/editors.mjs` lose a letter.

## 9. A page

`src/page/tab.blood`, `src/load.blood`

Scripts run in the order of the document, then come `DOMContentLoaded` and `load`. An error ends one script and not the page.

A script sees the page only as far as it has been read. In the head there is no `document.body` yet, and `body.append()` puts something before what follows. We parse the whole file at once, so everything after the first such script is taken out of the tree again and kept on a tape (`70_window.js`). Before each script the tape comes back up to that script. What a script writes with `document.write` goes to the front of the tape, and a script from elsewhere in it is waited for.

A page that takes longer than 50 ms to arrive is shown before all of it is here. It cannot simply be parsed further, because scripts have changed it in the meantime. So the parser keeps a second tree that no script sees (`src/html/reader.blood`), reads on in that one, and copies what is new to the page. Nodes are numbered in the order in which they are made, and a number is never used again, so both sides know what belongs where. The test `a page in parts is the same page` cuts eight pages at every byte.

The same reader helps when a script writes `<div>` with `document.write` and leaves it open. What follows was parsed already, as if that `<div>` were not there. So the text goes into the source behind the script, and the page is read once more from that place. Scripts that have been asked for keep their elements, so nothing is fetched or run twice.

For `cyclops fetch` the page has a clock of its own. When nothing is left to do but wait for a timer, the clock jumps to it. A page that waits five seconds is done at once. With `cyclops serve` the clock follows real time.

## 10. The debugger's protocol

`src/cdp`

The Chrome DevTools Protocol is JSON over a WebSocket. A client sends `{"id":1,"method":"Runtime.evaluate",...}` and gets an answer with the same `id`. Events have no `id`.

Puppeteer and Playwright both speak it, but not in the same way: Playwright attaches to a "tab" around each page and expects events in a certain order. `browser.blood` keeps those sessions, `commands.blood` answers, `events.blood` tells. A new tab has no JavaScript machine until a command needs one (`Browser.rouse`): most clients say a dozen things that do not, and then go to another page. A frame of another origin is a target of its own with its own JavaScript machine, see `frames.blood` and `72_frames.js` in the prelude.

A worker is such a tab too, one without a document. `workers.blood` hires it when a page asks, and `74_workers.js` holds both ends of the line between them: messages cross as bytes. The bytes of a picture are copied once on the way, and not at all if the page gives them away (`transfer`). At first a worker ran in the machine of its page, and what it assigned without declaring turned up there. A machine for each costs 2 ms.

`importScripts` has to stop a script in the middle until the network has answered. `park.blood` leaves its stack, lets the answer in, and goes back to it, see [JavaScript](#7-javascript). Messages that come meanwhile wait in their order.

## 11. The kernel

`src/cdp/kernel.blood`, `house.blood`, `server.blood`

At first one thread did everything. A script that computed for five seconds held up every other tab for five seconds.

Now a tab lives in a house: a `Browser` of its own on its own thread, with the frames of the page and the windows it opens. What can reach each other directly lives together, and all else goes through messages. The kernel in front never runs a script, so it always has time. It keeps the clients, knows which houses there are, and sends each command on. It does not have to search: the number in the name of a tab or a session says which house it is in.

| | One thread | Houses |
| --- | ---: | ---: |
| Longest wait of a quiet tab while another computes for 4 s | 4,900 ms | 0.3 ms |
| Memory of ten large pages | 158 MB | 173 MB |

What all pages share is in `src/net/commons.blood` under one lock: cookies, `localStorage`, idle connections. A page keeps a copy of its cookies, and the jar has a counter. Before a page runs, its house compares the counter and fetches a new copy if it has moved. The first version sent messages about changed cookies instead, and one of the ways to change a cookie was forgotten.

A house can also fall. Blood stops the program at a wrong index or a sum that does not fit, by calling `_exit`. That function is ours (`src/cdp/fallen.c`): if a house calls it, its thread stands still for good, and the kernel tells the clients that the tab has crashed (`fallen.blood`). It is safe to go on because the check came before the damage. Two things can still go wrong. The house may hold the lock of the commons, and then the browser ends after all. And its memory is never given back, since nobody knows what half of it means. So a page cannot do it over and over: after four workers it gets no more, and after 32 houses the browser ends, for whoever watches over it to start it anew.

Try: `node tools/houses.mjs`, then set `MAX_HOUSES` to 1 and see which cases fail.

## 12. An agent

`src/mcp`, `src/cdp/agent.blood`, `src/js/tools/agent.js`

A model that uses a browser pays for every word it reads and for every step it takes. Clients of the DevTools protocol are made for programs: to press a button takes a selector, three events and a guess how long to wait. `cyclops mcp` makes that one step.

It is a client of the kernel like the others, only in the same process. A tool becomes one command, `Cyclops.act`, and the house of the page does all of it: press, wait, say what is new. The house can do the waiting better than anybody outside. It sees which requests are on their way, and when only timers are left it moves the clock of the page to the next one (`Browser.tend`). A button that shows something after 700 ms has shown it within a millisecond.

When is a page at rest? Not when all requests are over, since some never end. What was on its way before a click does not count for that click, and five seconds after the page is there nobody waits any longer.

The page's half reads the document with the same code as `fetch --markdown`, but asks `mark` what stands for a link or a button. The number in `{e12}` belongs to the element and not to the reading, so it still fits after the next one. No later document of the tab uses it again (`count_marks`): at first every page began with 1, and an agent that had read "Show balance" as `{e2}` could press "Send all money" on a page that had come in between. What is new after a click is the difference between two readings, line by line.

For a question about a known page, `fetch --query` and MCP `query` call the same passage ranker in `src/js/tools/agent.js`. It scores visible lines and returns their original positions. The [integration guide](integrations.md#find-and-quote-a-passage) explains how to read another batch.

Try: `node tools/mcp.mjs`, then set `AHEAD_MS` to 0 and see which cases notice.

## 13. What stays

`src/net/profile.blood`, `sealed.blood`, `session.blood`, `src/js/prelude/66_indexeddb.js`, `67_caches.js`, `59_packing.js`

Cookies, `localStorage` and databases outlive a page, and with `--profile-dir` the browser. They are kept as logs: a file only ever gets longer, by one entry for each thing that happened. To know what there is now, play the log from its start. A program that is killed while it writes leaves half an entry at the end. The next one sees that the checksum is wrong and cuts it off. Nothing else needs repair. When a log says much more than there is, it is written anew into a second file, which then takes the place of the first.

A database lives in the memory of the pages that use it. When a transaction commits, the page sends its changes as one piece of bytes. The browser adds them to the log and passes them to the other pages of the origin, without knowing what they mean. The page that opens the database next gets the whole log and plays it. That is why IndexedDB needs no second implementation in Blood, and why a value is stored as bytes: playing a log of thousands of records would be slow if each one had to become an object.

| 5,000 records with an index | In the page only | With a log |
| --- | ---: | ---: |
| Write them in one transaction | 285 ms | 480 ms |
| Read all | 58 ms | 87 ms |
| Open again after a reload | lost | 109 ms |

With a key each entry is sealed before it goes into the log. AES-GCM breaks down if the same nonce is used twice with one key, so a nonce is eight random bytes from the start of the browser and a count. What the log is about goes into the tag. Without that, somebody could rename the log of one site to that of another, and it would open.

Try: `node tools/signin.mjs`, then leave `about` out of `Sealer.seal` and `Sealer.open` and see which case notices. Or `node tools/profiles.mjs`, then let `whole` in `profile.blood` ignore the checksum and see what the killed browser leaves.
