# Can a recurring job skip inference?

**Scope correction.** We wrote the command grammar using the benchmark sentences. The numbers below describe a regression test for those commands. They cannot count toward the 30% goal on new tasks. See the [separate test on new field layouts](../fields/README.md).

On 29 December 2026 UTC, the development build of Cyclops and its SDK handled all three tested instruction formats locally. We compared this configuration with our existing moli 1.1.37 agent. Each adapter received the same goal strings. Each job started a new browser process. The model budget was one direct OpenCode Go request per batch per browser.

| Round | First | Inputs | Cyclops USD / 1k | moli USD / 1k | Reduction |
|---|---|---|---:|---:|---:|
| 1 | moli | Original | $0.00122 | $0.01471 | 91.7% |
| 2 | Cyclops | Original | $0.00130 | $0.01467 | 91.2% |
| 3 | moli | Changed | $0.00122 | $0.01566 | 92.2% |
| 4 | Cyclops | Changed | $0.00122 | $0.01566 | 92.2% |

**12/12 verified on each side.** The verifier checked the exact parcel and pickup details, the React receipt, and the saved Unicode note. The second pair changed the order from AB-420 to AB-437, the quantity from three to five and the text of the note. All four rounds used the same three known instruction patterns. These are repeated tests of a mechanism, with no independent held-out sample.

[Engine and SDK changes](https://github.com/jimnguyendev/cyclops/commit/97789cd058509722cd3c7e16a4757554de1ab7a3) · [What we learned](retro.md)

## What the numbers include

The earlier [compact planner](../direct/README.md) handles a batch in one model request. We froze the moli binary and [adapter at e232f83](https://github.com/jimnguyendev/cyclops/blob/e232f83/tools/bench-llm.mjs). On Cyclops the SDK first parses explicit requests and asks the browser to bind the controls. Requests outside the supported patterns go to the compact planner. A failed dispatch never triggers automatic resubmission. The test harness authorizes only local synthetic writes.

On an Apple M1 Max, the four moli requests used 674 input and 124 output tokens with zero cache reads. The API reported $0.00017550 in total list cost, and $0 extra billed under the subscription. Cyclops made no inference requests. Sampled browser CPU totaled **1.34 seconds for Cyclops and 0.59 for moli**. The token saving outweighed the additional CPU at the chosen rates.

We added $0.04 per browser CPU hour to list prices of $0.15 per million input and $0.60 per million output tokens, then divided by verified completions. The estimates include every attempt in these four rounds. CPU was sampled from the live process tree before shutdown with 10 ms resolution. The estimates exclude subscription, integration, client CPU, memory, network and storage. The displayed 1,000-task numbers are extrapolations.

The result compares complete configurations. A developer could implement deterministic rules on another browser. The experiment cannot show permanent exclusivity, support for arbitrary natural language or a saving on other workloads. The [adoption criteria](../../strategy.md) remain open.

## Reproduce

Run `node tools/check-bindings.mjs --require-target` offline from the repo root. It checks [all eight batches](paired.jsonl) against the original goals, counts model usage once per batch, checks completion and requires at least 30% lower estimated cost in each round. [A control with the released binary](stock.json) used the same new SDK and fell back to 169 input and 29 output tokens for the original three jobs.

The command grammar has been retired from the SDK and current benchmark. To reproduce this historical experiment, use a separate checkout of `97789cd` for the runner and build. Prepare the [fixtures and binaries](../../tasks.md#reproduce). Build commit `97789cd` with `tools/dev.sh release`, set `CYCLOPS_BIN` to that binary and `MOLI_BIN` to moli 1.1.37. Set `OPENCODE_GO_API_KEY` or select an active OpenCode Go account. The commands below allow at most eight API calls.

```sh
base=$(mktemp -d)
git archive e232f83 tools/bench-llm.mjs tools/bench-runtime.mjs tools/tasks packaging docs/demo docs/still.png | tar -xf - -C "$base"
for round in 1 2 3 4
do
  pair="moli cyclops"
  if [ $((round % 2)) = 0 ]; then pair="cyclops moli"; fi
  for name in $pair
  do
    runner="$base/tools/bench-llm.mjs"
    set --
    if [ "$name" = cyclops ]; then runner=tools/bench-llm.mjs; set -- --bindings; fi
    if [ "$round" -gt 2 ]; then set -- "$@" --variant; fi
    node "$runner" --ours "$CYCLOPS_BIN" --editors "$work" --direct --competitive --together --compact \
      --model deepseek-v4.1-flash --only "$name" --cases order,cart,editor --max-calls 1 \
      --cpu 0.0000111111111 --out "$work/round-$round-$name" "$@"
  done
done
```

The Cyclops development binary still reports the package version 0.13.0. Identify this build by its SHA-256 digest.

| Binary | SHA-256 |
|---|---|
| Cyclops development build | `bb9db5fc3958b63beb9e2660445024c3b95c2fd4c331a180e7742d2cac08bbf5` |
| moli 1.1.37 | `062110eb37bc0e6efd65306077c104a774269b31e414183e2939f3511fb8f357` |
