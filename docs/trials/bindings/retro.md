# What changed the cost of a verified task

## Where we lost time

We stopped too early after cutting the OpenCode CLI context. Calling the API directly and shortening the action format took the original batch from 15,598 input tokens to 169. Both agents could use the same planner. In the [matched test](../direct/README.md) the savings against moli still fell short of 30%. The remaining question was whether the browser already had enough information to execute a job safely.

We also built a temporary CDP adapter to test whether two form routines could run on moli. That explored portability and changed the comparison the user wanted. We discarded the prototype, left the moli binary and repository untouched, and reran all four pairs using the original adapter from `e232f83`. The [published records](paired.jsonl) exclude that experiment. Anyone can port open source code. A product comparison should pin what users can run today and identify which features they enabled.

## What worked and where it stops

The SDK recognizes three explicit English command patterns. Cyclops resolves controls on the live page and rechecks them before acting. It verifies the typed value or each counter increment. The caller still owns authorization and final verification. Reject an ambiguous match before dispatch. After a partial write, inspect the outcome before considering another submission.

The [released binary with the new SDK](stock.json) still needed one model call for three jobs. The development build needed none on the same instructions. Changing the shipment ID, quantity and note tested different values within known patterns. We designed the rules while looking at these tasks, so the [91.8% reduction](README.md) only describes these configurations on these fixtures.

Browser CPU increased from 0.59 to 1.34 seconds over 12 tasks. If model usage has zero marginal cost, the CPU comparison favors moli. With the token prices used here, skipping inference outweighed that increase. A workload that always falls back can pay for both matching and inference. Measure the match rate, partial failures, retries and integration cost on independent workflows before applying the [adoption criteria](../../strategy.md).

## Research and practice

[AgentOccam](https://arxiv.org/abs/2410.13825) studies how observation and action design affect web agents. We narrowed the browser response to control references and state. [Agent Workflow Memory](https://arxiv.org/abs/2409.07429) studies reuse of induced workflows. We hand-wrote these routines. [BrowserGym](https://arxiv.org/abs/2412.05467) motivates standardizing evaluation. We kept the goals and verifiers fixed in our own local fixtures. We did not run BrowserGym.

For the next comparison, record the competing binary, adapter revision, price model and oracle first. Keep a released-build control, inspect missing usage and failed attempts, then publish the code and trial records together. Run `node tools/check-bindings.mjs --require-target` to audit this experiment offline.

## Correction after the first comparison

We designed the grammar with the three benchmark instructions in front of us. It recognized their wording and skipped inference. Varying an ID or quantity left that advantage intact. Declaring the project target met was an error. We removed the grammar from both the SDK and the live comparison. The explicit form and counter primitives remain available to callers who already have those parameters.

For the [next trial](../fields/README.md), we froze the browser code, SDK and sampling plan before opening the eight templates. The model had to infer a mapping for each record. This addresses first encounters with field layouts only. A test of unrelated tasks must hold out entire workflows and include the cost of obtaining any structured inputs.
