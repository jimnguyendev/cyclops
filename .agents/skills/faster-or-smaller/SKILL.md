---
name: faster-or-smaller
description: How to change Cyclops so that pages get faster or take less memory, in one round instead of five. Use before any work on speed, memory, machine code or the garbage collector, and before handing a build to somebody who measures it.
---

# Faster or smaller

Most rounds were lost because the number that counts was looked at last. So look at it first.

## Before writing code

1. Write down one number that a user would notice, and how much it should change. "`===` on strings is
   inlined" is not one. "The page's scripts take 10% less" is.
2. Have a scene in `tools/gauge.mjs` that shows the problem. If it does not, add to the scene what the
   real page does and the scene does not, until it does. A problem that only shows on somebody else's
   machine costs a round for every guess.
3. Find out how much there is to win before building it: take the time or the memory away by a trick (a
   constant, a switch, a scratch script) and look at the number. If the best case is under 5%, stop.

   For memory, `python3 tools/blocks.py PID SECONDS` shows the blocks at the worst moment. Their
   sizes say what they are: ask of each why it is there before thinking about the collector.

## While writing

- One change, one build, one look at the gauge: `node tools/gauge.mjs OLD NEW --only SCENE`.
- Compare builds that were made the same way: `tools/dev.sh release` for both. After `build` the
  snapshot is not in the program, and the first page takes 20 ms longer.
- No gain means the change goes, however clever it was.

## Before a commit or a handover

1. `node tools/gauge.mjs OLD NEW` with all scenes. It takes about two minutes. Nothing may be `WORSE`.
2. `node tools/check.mjs full --bin NEW`, on the very file that is handed over.
3. Say what was not tried, and send the path, the commit and the sha256.

## What has misled us

| It looked like | It was |
|---|---|
| Loops seven times faster | A page runs thousands of functions a few times each: it was no faster at all |
| 90 MB more for properties | A count in the middle of work. `ps` and `top` showed no difference |
| All tests pass | Machine code was off. It had not found where strings are, and the interpreter is right as well |
| 600 MB of workers down to 16 | Only while the page was silent. A cookie woke them, and 540 MB went to the disk again, all day |
| Garbage that comes too fast for the collector | One line that made a value of 16 bytes out of every byte of a picture, 250 MB for a moment. Without it a picture took a fifth of the time |
| 60 MB more after a few quiet minutes | Nothing had grown. macOS does not count memory that was given back and used again, until it compresses it. `dirty` in `tools/blocks.py` counts it from the start |
| Four times faster than another browser | Their number had a wait of ten seconds in it, ours did not |

So: a scene needs the noise of a real page (timers, cookies, storage), a number from `ps` or `top`
beats one that we count ourselves, whatever is written to a disk is counted too, and two numbers are
only compared when both were taken in the same way.
