# What a web task costs an agent

Cyclops 0.13 adds short reads, changes since a previous read and a single MCP call that captures a PNG and a PDF from the current document. The [browser comparison](tasks.md) runs deterministic tasks separately.

## Direct OpenCode Go API

**$0.0150 per 1,000 verified tasks on Cyclops and $0.0148 on moli.** These are scaled estimates from six successes per browser on three development fixtures. The same compact planner worked on both. We did **not** reach a 30% competitive saving.

On 29 Dec 2026 UTC we ran DeepSeek V4.1 Flash against a shipment lookup, a React checkout and a Quill note. Both browsers got one request for the three jobs, each in its own process. We reversed browser order in round two. A separate verifier checked the exact parcel, receipt and saved note. We used the same [Go chat endpoint](https://opencode.ai/docs/console/go/#endpoints), temperature 0, thinking disabled, at most 512 output tokens and one request per browser per round.

| Direct API, three jobs per call | Input / call | Output / call | Verified | Estimated USD / 1,000 successes |
|---|---:|---:|---:|---:|
| moli 1.1.37, full commands | 291 | 85 | 6/6 | $0.03220 |
| Cyclops 0.13.0, full commands | 302 | 85 | 6/6 | $0.03290 |
| moli, compact | 167 | 29 | 6/6 | $0.01480 |
| Cyclops, compact | 169 | 29 | 6/6 | $0.01501 |
| moli, compact with changed inputs | 170 | 33 | 6/6 | $0.01577 |
| Cyclops, compact with changed inputs | 172 | 33 | 6/6 | $0.01603 |

**What drove the cost?** The earlier CLI run averaged 15,598 input tokens per three-job Cyclops call. Sending the same full planning prompt directly used 302. The compact planner replaces control marks with job-local action letters. The model selects actions and the SDK inserts an exact literal from that job's goal. Input fell to 169 and output fell from 85 to 29. No browser binary changed. The switch from CLI to API also disabled model thinking, so output savings across transports include that change.

Compared with moli using full commands, compact Cyclops cost 53.4% less. Once moli used the same encoding, Cyclops cost 1.4% more. The browser CPU samples were 0.41 vs 0.35 seconds across six jobs. Even at zero browser CPU cost, Cyclops tokens alone would cost $0.01425 per 1,000, above the $0.01036 target. With the current 29 output tokens and measured CPU per batch, reaching it would require about 76 input tokens or fewer per call. Any portable improvement must also be tested on moli.

**Accounting.** We divided the sum of all attempt costs by exact completions and scaled by 1,000. The [model list](https://opencode.ai/inference/go/v1/models) and recorded list prices agree at $0.15 per million input and $0.60 per million output tokens. No cache reads. We added sampled browser CPU at $0.04 per hour. The Go subscription reported $0 extra, with allowance usage recorded separately. This excludes subscription fees, client CPU, memory, storage and network. The variants changed the order number, seat count and note. They are not independent workflows or a reliability study.

**Failures during development.** Six earlier prompt designs included duplicate clicks, a wrong field value, a wrong seat count and a missing disabled button. We also tested a longer action menu in both orders. These eight exploratory rounds verified 16/24 on Cyclops and 11/24 on moli. They used different instructions and are kept separate from the fixed comparisons. [All development attempts](trials/direct/development.jsonl) · [Paired API records](trials/direct/paired.jsonl) · [SDK example](integrations.md#direct-api-planning)

Run `node tools/check-direct.mjs` offline to decode the recorded replies again, compare them to dispatched steps and recompute the table. Add `--require-target` for a nonzero exit when the matched comparison misses 30%. To collect fresh records after [preparing the browser binaries and fixtures](tasks.md#reproduce), set `OPENCODE_GO_API_KEY` or select a stored OpenCode Go account. The following runs use up to 12 remote model calls.

```sh
for mode in full compact variant
do
  for pair in moli,cyclops cyclops,moli
  do
    set --
    if [ "$mode" = compact ]; then set -- --compact; fi
    if [ "$mode" = variant ]; then set -- --compact --variant; fi
    node tools/bench-llm.mjs --ours ./cyclops --editors "$work" --direct --competitive --together "$@" \
      --model deepseek-v4.1-flash --only "$pair" --cases order,cart,editor \
      --max-calls 2 --cpu 0.0000111111111 --out "$work/direct-$mode-$pair"
  done
done
```

## Cyclops 0.13.0 vs six browsers

On 29 Dec 2026 we ran DeepSeek V4.1 Flash through OpenCode Go on an M1 Max. One live attempt per browser per task, with at most three decisions per attempt. We used the public 0.13.0 macOS arm64 binary. A separate verifier checked the exact parcel and pickup details, the React receipt for three seats at $105, and the Quill note after saving and navigating.

<!-- cost -->
| Browser | Verified | Model calls | USD/success, all input fresh | USD/success, observed cache |
| --- | ---: | ---: | ---: | ---: |
| Cyclops 0.13.0 | 3/3 | 4 | $0.003220 | $0.000422 |
| Blood Browser 0.1.12 | 2/3 | 3 | $0.003696 | $0.000874 |
| Lightpanda 1.0.11 | 2/3 | 4 | $0.005261 | $0.001046 |
| obscura 0.3.0 | 2/3 | 3 | $0.003751 | $0.000665 |
| moli 1.1.37 | 3/3 | 3 | $0.002549 | $0.000504 |
| Chrome headless shell 159.0.8154.112 | 3/3 | 4 | $0.003299 | $0.000489 |
| Chrome 159.0.8154.113 | 2/3 | 3 | $0.003871 | $0.001764 |
<!-- /cost -->

Each dollar column divides the cost of **all attempts** by verified completions. We priced 1M input tokens at $0.15, 1M output tokens including reasoning at $0.60 and one browser CPU hour at $0.04. The first estimate prices every input token as fresh. The second prices recorded cache reads at $0.003 per million. These are scenarios applied to one recording, not bills or separate runs. The CLI reported $0 in extra charges.

### What changed the result?

- **Chrome vs Cyclops.** The model skipped Search and tried to follow a link before it appeared on Chrome. The driver stopped the invalid plan. This is a planner failure. With uniform input prices, Cyclops cost 16.8% less per success across all attempts. With recorded cache reads that gap grew to 76.1%. Cyclops had 57,088 cache reads out of 61,975 input tokens, Chrome 28,672 out of 46,453. We could not control the provider cache.
- **Same successful tasks.** As a sensitivity check only, the checkout and note both passed on Chrome and Cyclops. Pricing all inputs fresh, those two tasks averaged $0.002642 and $0.002418 respectively, a difference of 8.5%. The main table still charges for every failure.
- **Same completion rate.** Cyclops, Chrome headless shell and moli finished all three. At uniform input prices, Cyclops cost 2.4% less than the shell. moli completed all three in three calls and cost least. With observed cache reads, Cyclops cost least.
- **Other misses.** The model repeated a malformed command during the Lightpanda lookup. Blood Browser and obscura returned “Saved” without the expected note text under this driver. The three tasks test DOM interaction only. See [separate layout checks](tasks.md) for visual outputs.

The same prompt allowed batching on every browser. Cyclops used its built-in semantic read and plan execution (`adaptive`). The others used a shared CDP adapter with numbered controls and short plans (`planned`). Observations and execution differ. Each task started a fresh browser, each decision a fresh CLI session with substantial fixed context. The starting browser rotated by task. These fixtures were used in development. A single sample cannot separate model randomness from browser behavior or establish a [30% competitive advantage](strategy.md).

CPU samples include the live browser process tree before shutdown, with 10 ms resolution. We excluded CLI CPU, subscription fees, RAM, network, storage, integration and exports. The [calculator](https://jimnguyendev.github.io/cyclops/#cost) reweights the same records. It never makes model calls.

### Reproduce the comparison

[21 attempts](trials/competitive/attempts.jsonl) · [Versions, settings and prices](trials/competitive/meta.json)

Verify the published tables offline from the repository root with `node tools/publish-benchmarks.mjs --check`. For a fresh run, prepare the [fixtures and browser binaries](tasks.md#reproduce) and connect OpenCode Go. This consumes up to 63 remote calls.

```sh
node tools/bench-llm.mjs --ours ./cyclops --editors "$work" --competitive \
  --model deepseek-v4.1-flash --only chrome,cyclops,bloodbrowser,lightpanda,headlessshell,moli,obscura \
  --cases order,cart,editor --max-calls 63 --cpu 0.0000111111111 --out "$work/competitive"
```

## What happens when both browsers share one call across jobs?

**Essentially a tie.** The seven-browser test above planned each job separately. In a follow-up we gave both adapters the same option to plan three independent jobs in one request. We ran moli first, then repeated in reverse order. Each job still had a fresh browser process and the same exact result check.

| Browser and planning method | Verified | Calls | USD/success, fresh input | USD/success, observed cache |
|---|---:|---:|---:|---:|
| moli 1.1.37, separate jobs | 3/3 | 3 | $0.002549 | $0.000504 |
| Cyclops 0.13.0, separate jobs | 3/3 | 4 | $0.003220 | $0.000422 |
| moli 1.1.37, grouped jobs | 6/6 | 2 | $0.000877 | $0.000313 |
| Cyclops 0.13.0, grouped jobs | 6/6 | 2 | $0.000873 | $0.000309 |

**Why moli won with separate jobs and fresh input.** On the shipment page the Cyclops plan stopped after Search. A new CLI session consumed 15,512 input and 166 output tokens just to return `CLICK e3`. The moli plan included `CLICK_LABEL Track parcel` in the first request. Both adapters supported this. The lookup cost $0.004823 on Cyclops versus $0.002422 on moli. Cyclops was slightly cheaper on checkout and note saving. Across all three jobs Cyclops used 61,975 input and 600 output tokens versus 46,453 and 1,128 on moli. The browser CPU difference was 0.04 seconds in total, under $0.000001. One extra decision explains the gap in this sample. With recorded cache hits the ranking reversed.

**What changed with grouping.** Cyclops used one request per three jobs, down from four. At fresh prices that cuts the estimate by 72.9% against its own separate run. With the same grouping on moli the difference was only **0.47%** (1.32% with recorded cache reads). Both produced the same actions. Cyclops dispatched three native plans per round while the CDP adapter issued eleven action commands. That saved protocol calls but barely moved the modeled cost.

**Why 30% remains out of reach in these runs.** The fresh-input target was $0.000614 per success against grouped moli. The 31,196 Cyclops input tokens alone cost $0.000780 per success. Even eliminating all output and browser CPU would miss the target at that input volume. Reusing a verified plan on another shipment avoided a new decision in an [offline integration check](../tools/check-planner.mjs). That check is excluded from the table. A comparison on repeated work must also give other browsers the option to reuse plans.

This is a small development sample using DeepSeek V4.1 Flash and the rates above. The CLI reported $0 extra. Three processes stayed open while waiting for a shared plan. No RAM charge or queueing delay is included. The two rounds repeat the same three fixtures. We cannot infer a reliable browser advantage or generalize to unrelated workloads.

[First round](trials/together/first/) · [Reverse order](trials/together/reverse/) · [SDK and trust boundaries](integrations.md#group-independent-jobs)

Run `node tools/check-together.mjs` to reprice both rounds offline. Each browser's shared usage in `plans.jsonl` counts once, plus any separate calls in `attempts.jsonl`. Add `--require-target` to fail unless both browsers finish every task and Cyclops saves at least 30% under both price assumptions. This local check is separate from the [held-out adoption criteria](strategy.md).

After preparing the same fixtures as above, reproduce the two rounds with up to four remote calls in total.

```sh
for pair in moli,cyclops cyclops,moli
do
  node tools/bench-llm.mjs --ours ./cyclops --editors "$work" --competitive --together \
    --model deepseek-v4.1-flash --only "$pair" --cases order,cart,editor \
    --max-calls 2 --cpu 0.0000111111111 --out "results-$pair"
done
```

## Did we save 30%?

In an earlier **Cyclops-only pilot** we did, under the prices below. This is an engineering result for a change in agent behavior. It cannot establish savings for other sites, other models or competing browsers.

| Local workflow | Calls before → after | Modeled cost before → after |
|---|---:|---:|
| Find a shipment | 3 → 2 | $0.002863 → $0.002887 |
| Buy three seats in React | 4 → 1 | $0.004409 → $0.000781 |
| Save a note in Quill | 2 → 1 | $0.002209 → $0.000696 |
| Per verified success (3/3 each) | 3 → 1.33 | **$0.003160 → $0.001455** |

The first attempt at batching failed. DeepSeek V4.1 Flash tried to type a number into a button. Two tasks finished and the modeled reduction was 21.8% including the failure. We clarified the action instructions, exposed control roles and rejected invalid typing. We reran the candidate on the same three fixtures and reused the original single-action baseline. The two builds were development snapshots reporting 0.12.0 on December 29, 2026. The rerun was neither randomized nor held out. The order lookup got slightly more expensive.

The revised run used 62,648 total tokens versus 139,281. Each decision launched a fresh OpenCode Go CLI session with substantial fixed context. We priced a million tokens at $0.15 for new input, $0.003 for cache reads and $0.60 for output, plus $0.04 per CPU hour. Total attempt cost divided by verified completions fell 53.96% with observed cache reads and 54.01% with all input priced fresh. The CLI reported $0 in incremental charges. The calculation excludes subscriptions, RAM, storage, traffic, integration and export. A persistent agent with smaller prompts may see much less benefit.

Inspect [initial attempts](trials/initial/attempts.jsonl) and [revised attempts](trials/revised/attempts.jsonl). Recalculate without sending anything to a model.

```sh
node tools/tasks/compare.mjs docs/trials/initial                     # expected failure
node tools/tasks/compare.mjs docs/trials/initial docs/trials/revised
```

On the 0.13.0 macOS binary all six successful recordings reached the right end state offline. Replay after installing the [fixture dependencies](tasks.md#reproduce). These runs cannot measure model quality or spend.

```sh
node tools/bench-llm.mjs --ours ./cyclops --editors "$work" --cases order,cart,editor --modes native --replay docs/trials/initial/attempts.jsonl --out "$work/control"
node tools/bench-llm.mjs --ours ./cyclops --editors "$work" --cases order,cart,editor --modes adaptive --replay docs/trials/revised/attempts.jsonl --out "$work/plans"
```

For a fresh paid or quota-consuming comparison on one binary, use the fixtures described below and run `node tools/bench-llm.mjs --ours ./cyclops --editors "$work" --model deepseek-v4.1-flash --modes native,adaptive --cases order,cart,editor --max-calls 16 --cpu 0.0000111111111 --require-target --out "$work/pairs"`. The gate fails on missing pairs, a lost success or savings below 30% in either pricing scenario. The [adoption bar](strategy.md) requires independent tasks and comparison with a tuned alternative.

## One decision for three actions

On 29 December 2026 we asked DeepSeek V4.1 Flash through OpenCode Go to track order AB-420, search and follow “Track parcel”. The first page only showed an order field and a Search button. In `steps` mode the model named the future link from the goal. The browser waited for the fetch and located the link before clicking it. The verifier checked the parcel ID, pickup location and day on the resulting page.

| Same development build, one local order | Model calls | Input (cache reads included) | Cache reads | Output incl. reasoning | Wall time | Scenario USD |
|---|---:|---:|---:|---:|---:|---:|
| Separate native actions | 3 | 46,283 | 15,104 | 156 | 34.54 s | 0.00482 |
| Native sequence | 1 | 15,461 | 11,520 | 272 | 12.93 s | 0.00079 |

Both succeeded without retries. Input plus output dropped from 46,439 to 15,733 tokens, **66.1%**. The two prompts differ in whether they permit planning ahead. Each call started a fresh archived CLI session. The CLI reported zero incremental charge for both runs. Scenario prices follow the assumptions below. Cache hits, reasoning and provider latency vary. This comparison used a local development build before the final visibility guard. The final build passed offline replay of both traces.

This is one pair of observations, with the sequence run first. It measures a change in how the agent is driven. A caller can also implement sequencing on top of other browsers. An offline replay of the same plan succeeded on Cyclops, Chrome headless shell and Lightpanda using the common adapter. That adapter sent four action commands (focus, insert text, click and click), excluding reads and verification. Cyclops handled the sequence in one `Cyclops.act` command. That earlier trial only compared Cyclops modes. An initial common-adapter replay timed out during navigation on Cyclops. All three passed after applying the same 2.5-second loading window to new documents as to initial loads.

### Try it without an LLM

Run `node tools/demo-steps.mjs ./cyclops` with a 0.13 binary and Node 22+. The script starts a local fixture, calls `open` and `steps` via MCP and writes both files in a fresh temporary folder. The live model comparison above timed the lookup only. The export is a separate test.

Here is a one-off alternative when the form returned marks `e1` and `e2` on page `p1`.

```json
{
  "name": "steps",
  "arguments": {
    "page": "p1",
    "steps": [
      {"target":"e1","text":"AB-420"},
      {"target":"e2"},
      {"label":"Track parcel"}
    ],
    "evidence": true
  }
}
```

The server validates the shape of all one to eight steps before acting. Literal text requires a field mark. Parameterized input uses a named field. A label must match exactly one visible enabled button or link by its accessible name. The browser waits after each action and sends back the final page. A dialog, document change or failure to settle interrupts the sequence before the next action. The last step can navigate. Earlier actions are never rolled back. Inspect the page before retrying and keep decisions requiring user confirmation outside the sequence.

### Reuse a verified plan

The demo first opens the local form, checks AB-421 and saves this template. Replace the address with the exact starting URL. Reopen that URL in the same tab before the second call.

```json
{"page":"p1","at":"https://example.org/orders","saveAs":"pickup","steps":[{"field":"Order number","param":"order"},{"label":"Search"},{"label":"Track parcel"}],"values":{"order":"AB-421"},"expect":"Parcel K74"}
```

```json
{"page":"p1","workflow":"pickup","values":{"order":"AB-420"},"expect":"Parcel K73","evidence":true}
```

Only the template is kept in memory for the tab. Supply new values and a fresh expected result each time. The expected text is a substring check. For consequential actions verify the underlying record independently. Saved plans use field and control names, never marks or literal typed values. Keep credentials out of plans.

### Read less, defer layout

Run `node tools/bench-context.mjs --ours ./cyclops` to check a 180-row catalog. A semantic read with `maxTokens: 512` returned 458 body bytes, full Markdown 6,494. Both required zero layout passes. Clicking Show desks took one. A filtered read with `{"as":"records","target":"main p","match":"PO-4001","maxTokens":256}` returned 118 bytes and needed no new layout. This measures bytes and layout passes, not a CPU speedup.

The budget is a conservative UTF-8 byte ceiling on the body, from 128 to 20,000. It excludes transport and headers. Use `mainOnly` for a single visible main region and `match` for a case-insensitive filter. Follow the returned offset with `from` (UTF-16 units for semantic text, source row index for records). Request a regional image with `look` and `target` when the task depends on appearance.

## How much text did Cyclops return?

On the 180-product catalog in `tools/tasks/pages.mjs`, a full MCP answer took 2,550 tokens. The first preview took **145 tokens** and retained the Show desks button. Changing just the heading to “Stock room updated” took **37 tokens** to report with a delta. Reading the updated page in full would have taken 2,551.

These are o200k_base counts of the text block including the page name, title and address, with the local port normalized to 8000. They exclude tool schemas, the agent prompt, planning, images and PDF. Expanding a preview costs another read. This single example measures the response size on a long page. It says little about total spending across a mix of tasks, browser CPU or memory. The browser still constructs the Markdown.

| MCP tool | Example arguments | Result |
|---|---|---|
| `open` | `{"url":"https://example.org","brief":true}` | Up to 280 UTF-16 code units and eight marks in the preview, plus the header and a clipping notice if needed |
| `read` | `{"page":"p1"}` | Expand the page, following the usual 20,000-character pagination |
| `read` | `{"page":"p1","target":"main"}` | Markdown for one matching element. An existing mark works too |
| `read` | `{"page":"p1","delta":true}` | One replacement range with one-based line numbers, or an unchanged message |
| `evidence` | `{"page":"p1"}` | Text, a viewport PNG image and a PDF embedded as an MCP resource |

A delta needs a previous complete Markdown snapshot in this document. A clipped, paged, scoped or alternative-format read clears that baseline. A delta with no baseline returns a regular read. Reading a delta advances the baseline. Click and type keep their ordinary change summaries and also support `brief`. A full navigation starts a new document with new marks. Keep the prior snapshot if you intend to apply the line edits.

Evidence waits for the normal page settling step, then captures the viewport and prints with backgrounds and CSS page size. It does not reload the page or write files on the server. It rejects a document change between the captures. A running script can still change the same document during capture. Print styles can differ from screen styles. Page text can be searched in the PDF, pixels in images have no OCR. Clients need to handle both the image block and the embedded resource.

## One OpenCode Go trial

On 29 December 2026, Cyclops 0.12.0 on an M1 Max completed one local order lookup with OpenCode CLI 2.6.6 and `opencode-go/deepseek-v4.1-flash`. The common CDP adapter showed the form to the model. It chose the following actions in three independent archived CLI sessions.

| Answer | Input incl. cache | Cache read | Output incl. reasoning |
|---|---:|---:|---:|
| TYPE e1 AB-420 | 15,414 | 1,792 | 70 |
| CLICK e2 | 15,427 | 1,792 | 25 |
| CLICK e3 | 15,441 | 15,104 | 107 |
| Total | **46,282** | **18,688** | **202** |

The verifier found parcel K73 and the pickup details at West Dock on Friday. It took 11.70 seconds overall, including 11.59 seconds in the CLI. There were no retries. This measurement includes the CLI's own instructions and session startup. The model did not see the expected result. The order page is short enough to fit either view. This trial predates the new native tools. An offline replay on the new build verified the native actions separately.

The CLI reported zero incremental cost. At example rates of $0.15 per million fresh input tokens, $0.003 per million cache reads and $0.60 per million output tokens the same counts give **$0.00432** before browser CPU. This scenario excludes subscription charges, any time-of-day multiplier and other infrastructure. See [OpenCode Go](https://opencode.ai/docs/console/go/) and its [model catalog](https://opencode.ai/inference/go/v1/models). The rates are configurable and never inferred from a model name.

One lookup gives no cross-browser cost ranking. Three short trials with a different local 3B planner during development also showed how sensitive results are to action formatting. Even with constrained choices the final pilot completed only one of five tasks. Those runs used a different driver and are excluded from the Go trial.

## Running the benchmark

Use the [local fixtures and binary paths](tasks.md#reproduce) and a connected OpenCode Go CLI. The following live commands send synthetic observations to the configured model and can consume quota. They never install a model. Each CLI launch starts in an empty directory. The CLI may still use its global configuration. No arbitrary sites are accepted.

```sh
# Paired trial on a development build, at most three CLI calls per command
node tools/bench-llm.mjs --model deepseek-v4.1-flash --smoke --modes steps --editors "$work" --out "$work/steps"
node tools/bench-llm.mjs --model deepseek-v4.1-flash --smoke --modes native --editors "$work" --out "$work/native"

# Offline replay using a common adapter on a different browser
node tools/bench-llm.mjs --replay "$work/steps/attempts.jsonl" --modes planned --only headlessshell --editors "$work" --out "$work/shell"

# One order, up to three CLI calls
node tools/bench-llm.mjs --model deepseek-v4.1-flash --smoke --editors "$work" --out "$work/order"

# Check the same decisions locally on a development binary, without any inference
node tools/bench-llm.mjs --replay "$work/order/attempts.jsonl" --modes native --editors "$work" --out "$work/replay"

# Optional larger comparison, with a global cap across all tasks and engines
node tools/bench-llm.mjs --model deepseek-v4.1-flash --max-calls 490 --editors "$work" \
  --only cyclops,lightpanda,obscura,moli,bloodbrowser,headlessshell,chrome \
  --modes full,brief --out "$work/comparison"
```

The five goals cover tracking, reserving the cheapest desk, resolving the urgent ticket, buying three seats in React and saving Vietnamese text in Quill. Use `--orders N` for up to 100 different numbers in one workflow. These variants share a template. Independent customer workflows need separate validation.

Full and brief use the same CDP adapter for all engines. Brief clips the first observation only. The model can request MORE. Native uses Cyclops.act for marked reads and actions. The `steps` mode uses the native sequence, while `planned` executes the same plan with the common CDP adapter. The driver accepts only marks that it showed to the planner and exact click labels from the goal. The verifier reads the complete local DOM separately. A retry is a new decision after invalid input or an unchanged observation. Trials stop on a verified goal, a terminal state, repeated lack of progress, seven decisions (three in competitive mode) or the global call cap. Check attempts and coverage before comparing any cost. Quota and transport errors abort the comparison.

`attempts.jsonl` records observations, actions, usage, wall time and browser process CPU samples. `summary.json` sums costs from all attempted tasks, including failures, then divides by verified successes. Zero successes yield a null price. Use `--input`, `--cache`, `--output` in USD per million and `--cpu` in USD per CPU second. Cache writes use the fresh input rate. CLI charges are reported separately. Cache warmth and CLI overhead can dominate. Repeat with rotated browser order before making comparative claims.
