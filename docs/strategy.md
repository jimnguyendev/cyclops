# Cyclops strategy

## Destination

Make Cyclops the default browser developers embed in AI agents. Start with a narrower decision. Can a team run its recurring web work at least **30% cheaper per verified success** while preserving correctness and the ability to inspect the result?

Our first pilot is for developers who render dashboards and print reports from web applications. A verified export preserves the requested report revision, chart values, labels and page breaks in the requested formats. They already have scripts, session management and browser tooling. Switching must pay for integration, failures and support.

The north star is **verified weekly web tasks completed by external projects**. Count distinct retained projects and report volume per project alongside the total. Keep synthetic tests, CI runs, downloads and stars separate. Collect usage only from opt-in pilots. Keep identifiers and content with the operator.

## Evidence as of 1 January 2027

The [release demo](integrations.md) verifies a repeated lookup. Three trials show what to test next.

- [Twelve web tasks through MCP](agent-cost.md#through-mcp-servers), written after the last change to the browser, cost 74% less than with the next cheapest tools at fresh prices and 49% less with the cache as observed. Cyclops finished 36/36, the others 32 to 35. This is above the 30% below, on one model, one harness and small public sites. It is 12 tasks and not the 100 that the adoption target asks for.
- [Long pages](trials/passages/README.md) used 27,731 input tokens across ten questions with local ranking, compared with 103,344 for full-page reads. Exact matches were 6/10 and 4/10. In a [separate retrieval test](trials/retrieval/README.md) at 13,500 bytes, Cyclops found the reference paragraph in 95 of 100 articles and TF-IDF in 96. Answer accuracy with this baseline remains open.
- [Interactive tasks](trials/miniwob/README.md) finished 9/12 versus 5/12 on the comparison agent. Search, food ordering and phone book navigation failed on both. Count these as regression cases from now on.

These samples leave the adoption target open. The next evaluation follows a user instruction through navigation, selection, verification and evidence capture. Report weekly return usage separately from the local results.

## What counts as a win

Before a run, fix the workload, required outputs, oracle, model, retry cap, cache assumptions and baseline. Include initial setup, retries, failed attempts and fallbacks. Divide the total cost of attempts by verified completions. With zero successes there is no meaningful unit cost. Never publish a cheaper figure by dropping failed tasks.

- For engineering, compare the same Cyclops build with one decision per action and with the P0 features enabled. Report uncached and observed-cache scenarios plus the CLI's reported charge. Preserve success on each paired task. A sample of local forms only tests a mechanism.
- For a competitive claim, compare against the least expensive alternative that meets the same requirements, including a well-tuned planner capable of batching actions on other browsers. Match session lifetime, concurrency, network, cache state, data and output quality. Rotate order and repeat measurements. Include model, browser compute and memory, storage, traffic, fallback and amortized integration costs. Report uncertainty and break down results by workflow.
- Freeze the comparison binary, adapter commit and settings before changing Cyclops. Keep the alternative’s existing features enabled. If the routing differs, describe both agent configurations. A hypothetical port belongs in a separate experiment.
- For adoption, require at least 100 independent held-out tasks from relevant workflows, a cost reduction of at least 30% and no more than a two percentage point loss in completion rate. Require comparable output quality and no critical wrong actions. Expand the sample if the result is inconclusive. A hundred class IDs on the same report template are one workflow.

### How to test new tasks

Freeze the implementation, baselines, prompts, retry limits and per-task checks before opening the evaluation split. Hold out entire sites and workflows. Include all steps from the original instruction through independently checked results, including any record extraction, navigation and recovery. Count wrong writes separately. Retire inspected cases to regression tests. Test on fresh sites after changing the system.

The [field mapping experiment](trials/fields/README.md) measures one step. Weight component savings by their share of previous spend before estimating a workflow impact. Verify the estimate against observed end-to-end costs before making a product claim.

## Investment priorities

| Priority | Work | Test |
|---|---|---|
| P0 | Render dashboards and export reports | Compare screen and print output with the source. Check SVG labels, canvas charts, tables, fonts and pagination before counting an export. |
| P0 | Fewer decisions through short plans, settling, exact label resolution and verified parameterized workflows | Count decisions and retries per success. Stop at ambiguity, confirmation or a new decision. |
| P0 | Use the minimum browser work for each request | Read semantically first, perform real interactions as needed and render only for visual work. Check DOM, layout, image and print behavior. |
| P0 | Reduce context | Measure bounded reads, filtered records, deltas, repeated content and regional screenshots. Count every expansion and model call. |
| P1 | Production reliability | Track site compatibility, authentication, isolation, recovery and explicit fallback to Chrome. Never silently repeat a write. |
| P1 | Distribution | Time a developer from install to first verified workflow through MCP or an existing automation stack. Target 30 seconds. |

Protect compatibility and security while testing these bets. Change the toolchain for a relevant fix or a measured benefit. Document the compatibility work, review native dependencies and rerun the network and agent suites. See the [Blood migration notes](blood.md).

## First 90 days

Treat Cyclops as an incubation project. For the first review cycle, reserve 50% of time for experiments and user research, 25% for reliability, 15% for benchmarks and release tooling, and 10% for integration and distribution experiments. These allocations are proposals. Revisit them after each two-week cycle.

| Period | Decision | Evidence to seek |
|---|---|---|
| Days 1–30 | Is the advantage large enough to matter? | Gather real failure cases and cost records, build the held-out suite, test P0 individually and together, and publish misses with wins. |
| Days 31–60 | Will teams switch? | Ten external integrations and at least five projects using it again the next week. Record onboarding time and reasons for reverting. |
| Days 61–90 | Is growth repeatable? | Thirty weekly active projects, voluntary integrations and evidence that savings persist at the users' normal concurrency. |

Ask about the last failed run, the previous bill, current alternatives, peak concurrency and the last attempted migration. Ask to test a sanitized workflow. A return visit and real workload are stronger signals than stated interest.

## When to change course

- **Scale** once cost, correctness and retention hold against credible alternatives.
- **Iterate** on compatibility if completion drops, on onboarding if teams cannot switch, and on the workload if users only return for rendering.
- **Stop the lowest-cost claim** if repeated fair comparisons show no durable advantage. Test whether all-in-one browser interaction and evidence capture alone are valuable enough to sustain adoption.

See [agent cost and replay](agent-cost.md), [browser comparisons](tasks.md) and the [engineering roadmap](roadmap.md).
