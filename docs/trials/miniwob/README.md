# Cost from instruction to verified result

**Cyclops completed 9 of 12 MiniWoB++ tasks. The existing moli agent completed 5.** On the five tasks both completed, Cyclops used 290 input and 24 output tokens against 461 and 45. At the [rates fixed before testing](protocol.md), those five successes cost **37.26% less** on Cyclops.

These are twelve short synthetic browser tasks with one seed each. Every successful Cyclops episode finished in one model decision. We have no comparable evidence here for long workflows, live websites or overall adoption.

## Cost per verified success

| Setup | Verified | Model calls | Input / output tokens | Browser CPU | Estimated USD per 1,000 successes |
|---|---:|---:|---:|---:|---:|
| Cyclops development build + planPage | 9/12 | 14 | 1,218 / 82 | 1.14 s | $0.02717 |
| moli 1.1.37 + existing compact planner | 5/12 | 11 | 1,510 / 191 | 0.89 s | $0.07020 |

The full trial includes every failure, retry and no-plan result. We divided total estimated cost by the number of terminal successes. The **61.29% reduction** combines shorter prompts and answers with a higher completion rate. Cyclops used more total browser CPU and model calls. The limited moli adapter missed some controls and its parser rejected some responses. A different agent can change the comparison.

We used an Apple M1 Max, fresh browser processes, DeepSeek V4.1 Flash through the direct OpenCode Go API and a $0.04 rate per browser CPU hour. CPU covers the live process tree sampled before shutdown, at 10 ms resolution. Token usage and CPU were measured. Prices are estimates scaled to 1,000 completions. Client CPU, RAM, network, storage, subscriptions and integration time are excluded.

| Pricing basis | Cyclops / 1k | moli / 1k | Saving on all attempts | Saving on five shared successes |
|---|---:|---:|---:|---:|
| Fixed before the trial, $0.15 input and $0.60 output per million | $0.02717 | $0.07020 | 61.29% | 37.26% |
| List costs returned by the API, equivalent to $0.30 and $1.20 | $0.05294 | $0.13842 | 61.75% | 38.50% |

All 25 responses reported zero cache reads and $0 in extra charges under the subscription. The fixed and fresh-input scenarios agree. The list prices in the responses were twice the ones we anticipated. We retained the original target and checked both sets of numbers. With zero marginal token cost, this trial does not establish a 30% CPU saving.

## Every task

| Task | Cyclops | moli |
|---|---|---|
| Click link | Pass | No control exposed |
| Enter text | Pass | Pass |
| Button sequence | Pass | Pass |
| Checkboxes | Pass | Wrong result |
| Greatest number | Pass | Unresolved control |
| Tab | Pass | Pass |
| Radio option | Pass | Invalid planner JSON |
| Dynamic text | Pass | Pass |
| Dialog | Pass | Pass |
| Search | Invalid action ID | Invalid planner JSON |
| Order food | Invalid action IDs | Wrong result |
| Phone book | No progress | Unresolved control |

The [first-run ledger](attempts.jsonl) contains the instruction, rendered text, model input, response, usage, attempted actions, CPU and result for each episode. The [frozen code](https://github.com/jimnguyendev/cyclops/commit/9433a53) used the existing moli observer and compact planner. We compared configurations. The same SDK technique could be implemented in other tools.

## What we learned

The earlier form trial assumed the application already held a record. Here both agents start with the page's own natural-language goal. Cyclops labels visible actions inline and keeps a separate control list. A model can reply with short numbers and literal text instead of repeating commands and labels. The browser rechecks the URL, mark, label, action type and state before acting. The independent task runtime decides whether the result is correct.

The main failure was moving to information that was not visible yet. In search, the model tried to select a result before it appeared. In the order task, the view missed JavaScript controls. In the phone book, three identical decisions clicked the current page. We tested direct event listeners and alternative prompts on the three misses. Only one of nine [additional development attempts](development.jsonl) succeeded. The result did not repeat. We discarded those variants and kept every original failure. An optional per-task `seen` set in the SDK now stops before paying for an identical view twice. An offline replay identified two redundant requests. The score gives no credit for this later change.

The [adoption criteria](../../strategy.md) remain open. These cases have now been inspected and belong in regression tests. The next evaluation must hold out entire sites and include independent multi-page workflows.

## Reproduce

The [MiniWoB++ project](https://github.com/Farama-Foundation/miniwob-plusplus/tree/9817e4c9618092f2db8962e13690ed718d3f4db8) provides the pages, generators and grader. This is a custom subset with a longer timeout and a fixed seed. The runner serves original files locally, hides the timer and duplicate instruction, and checks the terminal flag and raw reward. The upstream CSS references a missing stripe image. The downloader leaves that image missing.

Run `node tools/check-miniwob.mjs --require-target` offline to replay the recorded proposals, verify prices, compare the paired instructions and initial text, and check both thresholds. This audit uses the recorded grader outcomes. It does not reproduce the model calls.

For a new live run, use the current downloader and runner with the tested binaries below. Set `CYCLOPS_BIN` and `MOLI_BIN` to their paths. Configure an OpenCode Go account or `OPENCODE_GO_API_KEY`. The cap of 72 requests allows three decisions per browser and task.

```sh
work=$(mktemp -d)
node tools/fetch-miniwob.mjs "$work/html"
node tools/bench-miniwob.mjs --html "$work/html" --max-calls 72 --out "$work/live.jsonl"
```

| Binary | SHA-256 |
|---|---|
| Cyclops at 9433a53, still reporting 0.13.0 | `f2f03e46ae3ce230a4e3b27a70950e5e5711a3038304b82594e76f837cd0c3c2` |
| moli 1.1.37 | `062110eb37bc0e6efd65306077c104a774269b31e414183e2939f3511fb8f357` |
