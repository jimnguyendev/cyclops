# From install to a verified lookup

On Apple silicon or Linux x64/arm64, use Node 22+, curl and tar. The launcher verifies the binary against the release checksums and caches it under `~/.cache/cyclops/0.13.0` by default. The demo checks two shipments and prints the temporary folder containing parcel.png and parcel.pdf. No API key or inference. Measure cold install and warm reuse separately. The onboarding target is 30 seconds, including the download. To use an existing binary set `CYCLOPS_BIN` to its absolute path.

## Using npx

The public GitHub release works without an npm registry account. The first command downloads the small launcher and the binary for your platform. The second uses the tagged repository.

```sh
npx -y https://github.com/jimnguyendev/cyclops/releases/download/v0.13.0/cyclops-agent.tgz demo
npx -y github:jimnguyendev/cyclops#v0.13.0 demo
```

On one Apple M1 Max, the release launcher verified two orders and wrote the PNG and PDF in 6.17 seconds with a fresh binary cache and 1.31 seconds on reuse. Node and npm were installed beforehand. Network time will vary.

## MCP

For a standalone install run the [installer](../install.sh) and put `~/.local/bin` on PATH. These are alternative setups. Replace `cyclops` with its absolute path if your editor uses a different PATH.

```sh
claude mcp add cyclops -- cyclops mcp
codex mcp add cyclops -- cyclops mcp
```

[Cursor](https://cursor.com/docs/context/mcp) in .cursor/mcp.json

```json
{"mcpServers":{"cyclops":{"command":"cyclops","args":["mcp"]}}}
```

[OpenCode v2](https://opencode.ai/docs/mcp-servers/) in opencode.jsonc

```json
{"mcp":{"servers":{"cyclops":{"type":"local","command":["cyclops","mcp"]}}}}
```

For network-facing use review [security](security.md) and consider `--block-private-networks`. Use one process and one private profile folder per identity. Omit `--profile-dir` for short-lived jobs. Do not use valuable credentials. A persistent session needs access controls even after the browser stops.

## Playwright

Install `playwright-core` in your own project and import [the session helper](../packaging/session.mjs) from a checkout or install the .tgz with npm and import from `cyclops-agent`. Put the binary on PATH or pass `bin`.

```js
import { chromium } from 'playwright-core'
import { withVerifiedPage } from 'cyclops-agent'

const title = await withVerifiedPage(chromium, {
  url: 'https://example.org/', ready: 'h1', onAttempt: console.log,
}, async page => page.locator('h1').first().innerText())
console.log(title)
```

Each job gets a fresh browser process and context. After a tab closes, `await recover()` from the callback's second argument opens a blank tab in that context. Inspect the server state before deciding how to resume. A lost process requires a new job. The optional `downloadExport(page, '/receipt.csv')` reads a small same-origin GET into a Buffer, with a 1 MiB default transfer limit in the adapter. Inspect the result and choose a local filename yourself. This helper does not implement browser-wide download interception or cap the engine's own buffering.

For a **trusted, public, repeatable** start page only, specify both `repeatable: true` and `chrome: '/absolute/path/to/chrome'`. If Cyclops fails to open the page or find the ready selector, the helper tries a fresh Chrome once. Even a GET can have side effects. Never opt in for sign-in links, token-bearing URLs or pages that write on load. No cookies, profile or prior actions transfer. Once your callback begins, failures propagate directly. The operator should charge both startup attempts and the entire job to its outcome. The adapter assumes trusted URLs and is separate from MCP.

## Browser Use

Start `cyclops serve --port 9222` on loopback, then supply that endpoint to a [Browser Use browser](https://docs.browser-use.com/customize/browser/all-parameters) in your existing project.

```python
from browser_use import Browser
browser = Browser(cdp_url="http://127.0.0.1:9222")
```

This is a connection example. Clients relying on Chrome-specific CDP features need their own compatibility checks.

## Reliability checks

- `tools/mcp.mjs` covers forms, frames, changed controls, interruption and evidence. `tools/signin.mjs` checks local login, profiles and uploads. `tools/profiles.mjs` covers persistence.
- `CYCLOPS_BIN=./cyclops node tools/session.mjs /path/to/playwright-core /path/to/chrome` checks job isolation, recovery, export limits, missing binaries and a lost acknowledgement after a POST.
- [Local React and Quill tasks](tasks.md) test interaction. [Public site text checks](benchmarks.md) for Next.js and Vue documentation do not establish that every hydrated app works. Record app version, selector, engine, elapsed time, fallback reason and final verification per integration. Keep private URLs and page content out of shared reports.
