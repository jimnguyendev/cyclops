# How much does a long page cost?

On the **four questions both agents answered exactly**, Cyclops used 11,420 input tokens and moli used 43,671. Each generated 21 output tokens. At the list prices returned by the API plus sampled browser CPU, that works out to **$0.86 vs $3.28 per 1,000 exact answers**, a 73.70% reduction. The saving on those four answers was **$0.00967**. The Go subscription charged **$0 extra** across the experiment.

This pilot compared two ways to answer a question from a long page. The unchanged [moli observer](../../../tools/tasks/agent.mjs) sent the full visible text to the model. Cyclops ranked visible passages in the browser and sent a selection. A different agent could perform its own retrieval. This comparison does not establish a lead over such an agent, or a saving on short forms, navigation or writes.

## What we measured

We ran one question on each of ten distinct 40–64 kB articles. We rendered all the supplied paragraphs from each article as local HTML. The question came from [Stanford's SQuAD 1.1 training set](https://rajpurkar.github.io/SQuAD-explorer/) and the annotated answer stayed with the scorer. Article selection and grading were [fixed before running](protocol.md). The documents were held out during implementation. The model may have encountered them during training. This custom subset represents one read-only workflow.

| Ten attempts per agent | Cyclops development build | moli 1.1.37 |
|---|---:|---:|
| Exact answers | 6 | 4 |
| Model requests | 10 | 10 |
| Input tokens | 27,731 | 103,344 |
| Output tokens | 65 | 68 |
| Browser CPU, total | 0.41 s | 0.31 s |
| Mean final process tree RSS | 38.62 MiB | 51.95 MiB |
| Estimated cost across all attempts at response prices | $0.00840 | $0.03109 |
| Extra subscription charge | $0 | $0 |

The same model, DeepSeek V4.1 Flash, received the same question and instructions and had one attempt. Both saw the same initial text. We alternated order and used fresh browser processes on an Apple M1 Max. CPU is sampled before shutdown at 10 ms resolution. RSS is a final sample, not peak memory. Client CPU, memory charges, network, storage, integration and subscription fees are excluded.

| USD per 1,000 verified answers | Cyclops | moli | Reduction |
|---|---:|---:|---:|
| Four shared successes, fixed rates | 0.43187 | 1.64117 | 73.69% |
| Four shared successes, response prices | 0.86327 | 3.28199 | 73.70% |
| All attempts including misses, fixed rates | 0.70053 | 3.88646 | 81.98% |
| All attempts including misses, response prices | 1.40031 | 7.77206 | 81.98% |

Fixed rates were $0.15/M input and $0.60/M output. Responses quoted twice those prices. Cache reads were zero. Each row includes browser CPU at $0.04/hour. The allowance field summed to 0.00503838 for Cyclops and 0.01865088 for moli. No dollar charge was reported. Even **holding the number of completions equal**, the total estimated spend for the ten requests fell 72.97% at response prices. This sensitivity check removes the advantage from exact grading.

## Where the results differ

- Both matched the annotations for Dog, Estonia, Chihuahua and Space Race.
- On Detroit and John von Neumann, moli returned longer spans containing the annotated answer. Cyclops matched the expected span. Both longer responses are reasonable answers. This is why the shared comparison matters.
- Both gave the same longer spans for Philadelphia, Crimean War and Botany. Both missed the annotated historical period for Samurai. We kept all four misses in the primary ledger.
- Cyclops included the annotated paragraph in all ten prompts. A quote can occur in several paragraphs. The SDK returns the first matching ranked line, which may lack the evidence needed to support the interpretation. A literal match alone cannot verify the answer.

In development we sampled the first question in the paragraphs at the midpoints of five equal bands in each of the first 20 articles. A 5,500-byte cap retained 87 of 100 annotated paragraphs. At 13,500 bytes it retained 97. We chose the larger budget before the ten live pairs. BM25 and adjacent query terms rely on word overlap. A paraphrase without shared words can still fail. Ranking also spent more total browser CPU here. There was no paid retry or automatic expansion.

This pilot clears the cost threshold for the measured configuration. Four paired exact successes cannot establish a population effect. The [adoption criteria](../../strategy.md) remain open.

## Reproduce

[20 attempts](attempts.jsonl) · [Source hashes](frozen.sha256) · [Use the feature](../../integrations.md#find-and-quote-a-passage)

Download the public [SQuAD 1.1 data](https://rajpurkar.github.io/SQuAD-explorer/dataset/train-v1.1.json) once. Source material and answer excerpts are credited to the SQuAD authors and Wikipedia contributors under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The audit rebuilds all prompts from paragraph indices, checks their hashes, scores literal answers and reprices the recorded calls offline.

```sh
curl -fsSL https://rajpurkar.github.io/SQuAD-explorer/dataset/train-v1.1.json -o /tmp/train-v1.1.json
node tools/check-passages.mjs --data /tmp/train-v1.1.json --require-target
```

For the browser check, set CYCLOPS_BIN and MOLI_BIN to the matching binaries. The pinned SHA-256 values are in [the sampler](../../../tools/tasks/passages.mjs). The first command below uses a development page without calling a model. The second makes up to 20 remote requests against the active Go account and requires a fresh output path. Repeated trials on these articles are regression tests.

```sh
node tools/bench-passages.mjs --data /tmp/train-v1.1.json --dev
node tools/bench-passages.mjs --data /tmp/train-v1.1.json --out /tmp/passages.jsonl --max-calls 20
```
