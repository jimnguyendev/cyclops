# One agent, seven sets of browser tools

Recorded on 1 Jan 2027 on an Apple M1 Max with `tools/bench-mcp.mjs`. [What it means, and what it does not](../../agent-cost.md#through-mcp-servers).

| Folder | Tasks | Rounds | Attempts |
| --- | --- | ---: | ---: |
| [`unseen`](unseen/) | 12, written after the last change to Cyclops | 3 | 252 |
| [`tuned`](tuned/) | 11, read while changing Cyclops | 2 | 154 |

`meta.json` has the prompt, the tasks, the prices and the versions. Each line of `attempts.jsonl` is one attempt: whether the answer was right, its calls, tokens, browser CPU and time, and for every call the tools used, their arguments and the size of the answer. We left out the text of the pages.

An attempt ends with an answer or after 20 calls. Four ran at a time, and neighbours in the queue used different browsers. Each had a fresh browser.

```sh
node tools/bench-mcp.mjs --servers servers.json --editors DIR --rounds 3 --new
```

`servers.json` maps a name to `{ "command", "args" }` of an MCP server. `DIR` has the editors for the local pages, see [how to prepare them](../../tasks.md#reproduce). The model runs over the network with an OpenCode Go account, and a round of twelve tasks on seven servers makes about 650 calls.
