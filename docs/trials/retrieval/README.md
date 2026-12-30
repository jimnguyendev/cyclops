# How much of a page should an agent read first?

Cyclops found the annotated paragraph in **93 of 100** articles at 5,500 bytes and **95 of 100** at 13,500 bytes. Client-side TF-IDF reached 93 and 96 on the same questions. Neither approach has a clear advantage on this sample.

| Ranker | Byte limit | Found | Ranked first | Found only by this ranker | Mean JSON bytes | Errors |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Cyclops | 5,500 | 93 | 74 | 1 | 4,984 | 0 |
| TF-IDF | 5,500 | 93 | 71 | 1 | 5,003 | 0 |
| Cyclops | 13,500 | 95 | 74 | 1 | 12,964 | 0 |
| TF-IDF | 13,500 | 96 | 71 | 2 | 12,991 | 0 |

The smaller read reduced mean Cyclops response bytes by 61.6% and lost two hits. It meets the [protocol](protocol.md) threshold for further testing. Keep 13,500 as the default until we measure how often a smaller read requires another call and whether the resulting answer has a valid citation.

These are reconstructed pages with one answerable question each. Both methods received the same question and whole paragraphs. The TF-IDF client already had every paragraph. The byte counts cover only the ranked response. They exclude fetching the page, model tokens and any follow-up. This experiment measures retrieval alone.

## Reproduce

Use Node 26, the [SQuAD 1.1 training file](https://rajpurkar.github.io/SQuAD-explorer/dataset/train-v1.1.json) and Cyclops [0.14.1](https://github.com/jimnguyendev/cyclops/releases/tag/v0.14.1). The [script](../../../tools/bench-retrieval.mjs) verifies the dataset digest, excludes the pilot articles and serves the pages on loopback. It makes no model calls. Run from the repository root.

```sh
node tools/bench-retrieval.mjs train-v1.1.json "$(command -v cyclops)" > runs.jsonl
diff -u docs/trials/retrieval/runs.jsonl runs.jsonl
```

Each [row](runs.jsonl) records the question ID, annotated line, byte limit, ordered source line numbers and byte counts. Source lines start at one. Count a hit when the annotated line appears anywhere in the list.
