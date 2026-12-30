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

## When another scene slows down

- Keep the raw runs. Check the spread with `node tools/gauge.mjs OLD OLD --only SCENE --rounds 5`,
  then compare OLD and NEW on the same quiet machine. Keep builds and test suites off the timing run.
  With an even number of runs the gauge picks the upper middle value. Overlap can hide a shift, so
  look at the pairs even when the `WORSE` column is empty.
- Check whether the code ran. For layout, take the difference in `LayoutCount` and `LayoutDuration`
  from `Performance.getMetrics` around the work. Compare CPU time with elapsed time.
- In `photos`, the second batch follows 23 seconds of chatter. Workers can put buffers in files
  after 20 seconds. Compare the first write after sleep with a warm repeat. To isolate that cost,
  change only the storage delay in a scratch build and keep the wait, messages and checksums.
  Count idle memory and bytes written too.

## Agent benchmarks

- Check the configured provider and the user's compute budget first. Ask before downloading
  weights or running inference on the user's CPU or GPU. A request for light tests leaves
  the full comparison and performance runs for later.
- Use a recorded order with `tools/bench-llm.mjs --replay FILE` for driver checks. For a live
  smoke test, use the chosen fast model with `--smoke` and keep the CLI usage record.
- Separate browser text size from total model input, cache reads, reasoning and output. A new
  CLI session can add thousands of tokens to a short interaction. Include failed attempts
  when dividing total cost by verified completions. Record subscriptions and estimated rates
  separately from the cost reported by the CLI.
- Freeze the competing binary, adapter commit, options, goals, prompts and checks before
  changing Cyclops. Keep existing features enabled. Never implement a competing feature
  for a product comparison. Only test a port separately if asked. Open source makes a
  port possible. That tells us nothing about availability today.
- Count a shared request once plus all fallbacks. Compare the input-only price floor with
  the target before tuning CPU. Run the same SDK on the released browser as a control.
  Label routing differences and distinguish known commands from held-out tasks. Reprice
  saved records with `node tools/check-fields-cost.mjs --require-target` and document the
  bottleneck, failed approaches, tradeoffs and remaining limits in a retrospective.
- Freeze product code and scoring rules before opening held-out pages. Split by workflow
  and site. A new ID, paraphrase or translated key alone does not create a new task.
  Retire opened examples to regression tests. Never ship or score a grammar written to
  recognize benchmark instructions as evidence of first-encounter savings.
- Distinguish structured inputs from free text. Include the cost of obtaining a record
  if the application lacks it. Report component savings separately from end-to-end
  savings. A field mapping audit cannot certify the overall 30% goal.
- Compare all attempts and the intersection of verified successes. Require the same
  initial text and goals, inspect adapter failures and preserve every first-run failure.
  Check `node tools/check-miniwob.mjs --require-target`. If response prices differ from
  the frozen assumptions, report both scenarios and the subscription charge separately.
- Separate harness overhead from the page. Compare the same prompt with `--direct` before
  changing formats. For a matched planner test, use the existing shared settings. Chat Completions
  totals already include cache reads and reasoning. Check list cost against the response,
  record subscription usage separately and run `node tools/check-direct.mjs` offline.
- Rank DOM interaction and visual output separately. A Markdown printout serves a different
  use case from a PDF with the page's CSS. Test extracted text as well as pixels.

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
