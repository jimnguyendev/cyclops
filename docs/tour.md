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

`src/net/network.blood`, `http.blood`, `cookies.blood`, `websocket.blood`

HTTP/1.1 is text: a few header lines out, header lines and a body back. A body ends in one of three ways: after `Content-Length` bytes, after the last chunk, or when the server hangs up. `http.blood` decides which.

One loop serves every connection of every page. It asks the system which sockets are ready and never waits for a single one. That is why ten pages need one thread.

A page from the network must not be sent on to a `file:` address. Without that rule a website could read files on the machine.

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

There are no fonts. The width of a word is a guess from its letters, so boxes are some pixels off, which is close enough to click on them.

This part was JavaScript at first, in the prelude. It took 80 to 90 % of the time on large pages. The old version was kept until both agreed on every box of 300 random pages.

Try: switch the memory in `Layout.block` off and time a page with deeply nested flex boxes.

## 7. JavaScript

`src/js`

1. `lexer.blood` turns text into tokens and `parser.blood` turns tokens into a syntax tree (`ast.blood`). `early.blood` reports the errors that must show before anything runs.
2. `compiler.blood` and `compile_expr.blood` turn the tree into instructions for a stack machine (`ops.blood`).
3. `fuse.blood` joins instructions that often follow each other, such as "read a variable, read a number, add".
4. `simple.blood` runs the instructions that need only the stack. `interp.blood` runs all the others.
5. `shapes.blood` stores objects. Two objects with the same names in the same order share one list of names, so a lookup that worked once can be repeated without searching.
6. `gc.blood` finds what nobody can reach any more.

Values, objects and strings live in vectors of the machine and refer to each other by number. A closure keeps the variables it uses in cells; all other variables stay on the stack.

`tools/fuzz_js.mjs` writes random programs and compares the results with Node. It found more mistakes than all the hand-written tests together.

Try: run `node tools/fuzz_js.mjs` after changing one operator in `calculate_other` and see how it reports the difference.

## 8. The prelude

`src/js/prelude`

Much of a browser is easier to write in JavaScript than in Blood: `Array.prototype.map`, events, `fetch`, form controls, IndexedDB. These files run in every page before its first script. They get an object `host` with raw functions of the engine, which the page never sees.

The prelude is 600 KB. Compiling it for every page took two thirds of the time a page needed to start. Now the build compiles it once and keeps the bytecode in the program (`image.blood`).

## 9. A page

`src/page/tab.blood`, `load.blood`

Scripts run in the order of the document, then come `DOMContentLoaded` and `load`. An error ends one script and not the page.

For `cyclops fetch` the page has a clock of its own. When nothing is left to do but wait for a timer, the clock jumps to it. A page that waits five seconds is done at once. With `cyclops serve` the clock follows real time.

## 10. The debugger's protocol

`src/cdp`

The Chrome DevTools Protocol is JSON over a WebSocket. A client sends `{"id":1,"method":"Runtime.evaluate",...}` and gets an answer with the same `id`. Events have no `id`.

Puppeteer and Playwright both speak it, but not in the same way: Playwright attaches to a "tab" around each page and expects events in a certain order. `browser.blood` keeps those sessions, `commands.blood` answers, `events.blood` tells.
