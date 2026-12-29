# Direct API measurements with the same planner

This earlier test used Cyclops 0.13.0. See [the follow-up with local actions](../bindings/README.md) for the development build.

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

**Failures during development.** Six earlier prompt designs included duplicate clicks, a wrong field value, a wrong seat count and a missing disabled button. We also tested a longer action menu in both orders. These eight exploratory rounds verified 16/24 on Cyclops and 11/24 on moli. They used different instructions and are kept separate from the fixed comparisons. [All development attempts](development.jsonl) · [Paired API records](paired.jsonl) · [SDK example](../../integrations.md#direct-api-planning)

Run `node tools/check-direct.mjs` offline to decode the recorded replies again, compare them to dispatched steps and recompute the table. Add `--require-target` for a nonzero exit when the matched comparison misses 30%. To collect fresh records after [preparing the browser binaries and fixtures](../../tasks.md#reproduce), set `OPENCODE_GO_API_KEY` or select a stored OpenCode Go account. The following runs use up to 12 remote model calls.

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
