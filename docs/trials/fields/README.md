# Filling an unfamiliar form from a record

A developer has a record keyed in Vietnamese and needs to fill a previously unseen English form. With Cyclops, the model sees the key names and the browser's field labels and types. It returns an array such as `[3,2,1]`. The browser and SDK keep the original values and check each write. Neither the model nor a command template supplies the values.

**Eight of eight records matched in both the Cyclops field mapper and the existing moli setup.** The estimated cost per verified record fell 70.35% for this operation. Each setup used eight calls. The difference came from fewer input and output tokens. Cyclops spent more browser CPU time.

| Configuration | Exact records | Wrong writes¹ | Input tokens | Output tokens | Browser CPU | Estimated USD per 1,000 exact records |
|---|---:|---:|---:|---:|---:|---:|
| Cyclops development build + planFields | 8/8 | 0 | 855 | 84 | 0.44 s | $0.02294 |
| moli 1.1.37 + existing agent | 8/8 | 0 | 2,296 | 453 | 0.25 s | $0.07737 |
| Same Cyclops build + prior semantic planner | 7/8 | 1 | 2,452 | 453 | 0.47 s | $0.09212 |

¹ Records with any wrong value. On E11 the earlier planner swapped the family and given names. We charged the failed attempt. No configuration returned a partial record or abstained.

## What the test covers

We [fixed the implementation and protocol](https://github.com/jimnguyendev/cyclops/commit/5125396) before extracting the eight test templates from [FormFactory](https://github.com/formfactory-ai/formfactory/tree/b7ef0d669d77d2afd41ff4d51ab31becbdeff30b/templates). Unseen here means unseen by us during implementation. We cannot establish what the model encountered in training.

We used only the first three to five eligible inputs per template, 34 in total. The local pages reconstruct labels and input types, including an accessible label for both browsers. They omit the site's layout, other controls, scripts, validation and submission. The eight templates share one operation. E11's three fields also occur in A13. This is a small component test, separate from the official FormFactory evaluation.

One separate DeepSeek request translated the field labels into Vietnamese for the entire test set (162 input and 253 output tokens). We saved the translations before scoring, assigned synthetic values and shuffled key order. That setup request is excluded. This assumes an application already holds structured data. Deriving keys from labels makes the mapping easier than starting from an unrelated customer database. Extracting a record from a free-form request would have a cost of its own.

We held the browser workload and verifier constant. The [moli observer](https://github.com/jimnguyendev/cyclops/blob/e232f83/tools/tasks/agent.mjs) and [planner](https://github.com/jimnguyendev/cyclops/blob/e232f83/packaging/planner.mjs) are unchanged. The existing compact planner falls back to full commands when there are multiple values. It sends the record and asks for literal text. The new SDK requests only a mapping and uses the browser's field checks. This compares two agent configurations. It does not isolate the browser engine or imply exclusivity.

## Cost and limits

On an Apple M1 Max we rotated execution order, with a fresh process and a fresh direct OpenCode Go session for each attempt. DeepSeek V4.1 Flash used zero cache reads. We added list cost ($0.15 per million input tokens and $0.60 per million output tokens) to process-tree CPU sampled before shutdown at $0.04 per hour, then divided by exact successes. The table scales eight attempts per configuration to 1,000. Excluded costs include the subscription, client CPU, storage, memory and network. The subscription reported $0 extra. With CPU as the only marginal expense, moli cost less.

**What would a whole workflow save?** If every other step and success rate stays unchanged, the saving is 70.35% times the share of previous spend attributable to filling forms. At a 20% share the example saves about 14%. Reaching 30% would require at least 42.65% of spend in this step. That share has not been measured on customer workflows.

## Reproduce

[Fixed protocol](protocol.md) · [Translated keys and source labels](cases.json) · [All requests, answers and observed values](attempts.jsonl) · [SDK integration](../../integrations.md#fill-a-new-form-from-a-record)

Run `node tools/check-fields-cost.mjs --require-target` offline. It reconstructs model prompts and proposals, checks actual values, confirms no synthetic values appear in the field mapper's prompts and reprices all attempts. Run `python3 tools/field-cases.py` to inspect the original label and type pairs. No external HTML or scripts run in the browsers.

To repeat the 24 model requests, build commit `5125396` using `tools/dev.sh release` and run the harness from this report's checkout. Set `CYCLOPS_BIN` and `MOLI_BIN` to the two executable paths. Configure `OPENCODE_GO_API_KEY` or an active OpenCode Go account. Run `node tools/bench-fields.mjs --max-calls 24 --out /tmp/forms-new.jsonl`. After this trial these cases are regression tests. Any future change needs another untouched test set.

| Measured binary | SHA-256 |
|---|---|
| Cyclops on main, still reporting 0.13.0 | `566ddc52f638c06cda8aceb3112006fd7d67f56a942bc4edd9f1950809dd6cea` |
| moli 1.1.37 | `062110eb37bc0e6efd65306077c104a774269b31e414183e2939f3511fb8f357` |
