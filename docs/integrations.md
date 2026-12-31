# Dashboard exports and agent integrations

On Apple silicon or Linux x64/arm64, use Node 22+, curl and tar. The launcher verifies the binary against the release checksums and caches it under `~/.cache/cyclops/0.14.1` by default. The development demo prints the directory containing the weekly dashboard and report. No API key or inference. Measure cold install and warm reuse separately. The onboarding target is 30 seconds, including the download. To use an existing binary set `CYCLOPS_BIN` to its absolute path.

## Using the local launcher

```sh
packaging/agent.sh demo
```

The default launcher downloads the tagged engine. For the SVG fixes described in the [roadmap](roadmap.md), use `CYCLOPS_BIN=/absolute/path/to/your/build packaging/agent.sh demo`.

## Export a learning dashboard

These helpers are in the development checkout. Use Node 22+ and a Cyclops 0.14.1 binary or a current build. The tagged 0.14.1 SDK predates these helpers.

```sh
export CYCLOPS="$(command -v cyclops)"  # or the absolute path to a build
node tools/export-learning.mjs docs/demo/learning.json
```

The command prints a new private directory containing `dashboard.png`, `report.pdf` and the standalone `report.html`. Pass an output parent as the second argument to keep the directory outside temporary storage. Keep real reports outside the checkout. The example uses one local page, one browser process and no model.

Replace the [sample JSON](demo/learning.json) with weekly aggregates. Use a Monday in `YYYY-MM-DD` for `weekOf`, distinct enrolled and weekly active counts, seven daily active counts from Monday to Sunday, completed and assigned task counts, and four skill names with integer scores from 0 to 100. The single-page template accepts a nonempty class. With no assigned work the completion rate is shown as a dash. Use a separate export for each class.

For an existing dashboard, open a dedicated report view in the authorized Cyclops tab. Supply the tab's CDP sender and exact visible lines from the application's requested report. Have the app show a unique revision line only after data, charts and fonts are ready. Freeze that revision through export.

```js
import { exportDashboard } from './packaging/session.mjs'

const {png, pdf} = await exportDashboard((method, params) => session.send(method, params), {
  url: 'https://school.example/reports/week/52',
  expected: ['Lớp B1.02', '21/12/2026 – 27/12/2026', 'Bản báo cáo 4821'],
})
```

The results are Node buffers. Use `formats: ['pdf']` or `['png']` for a single output. PNG covers the full page. PDF honors print CSS and `@page`. The helper polls for matching lines for up to 5 seconds by default, excluding transport delays. It rejects a changed URL, an interrupted or clipped semantic view (20,000 bytes) and text changes detected after either capture. No files are returned on failure. An unchanged text snapshot cannot detect canvas-only changes, check the contents of the printed file or establish tenant identity. Verify the output against the source data and enforce authorization in the application. Keep separate sessions and private output directories for each identity.

For the sample, check that the PNG is 1240 × 876 and that the PDF has one page. With Poppler, run `pdftotext -layout report.pdf -` in the output directory. Look for the correct week, class, 136 of 160 assignments, 85% completion and the four skill scores. Inspect the bars in both formats.

### Smaller PDFs and repeated exports

The current development binary accepts `rasterDpi` in `Page.printToPDF`, `--pdf-options` and the dashboard helpers. Use 192 for the original resolution, 144 for a smaller file or 96 for a low-resolution preview. The CLI and SDK default to 192. The learning demo defaults to 144 and reads `CYCLOPS_PDF_DPI`. Resolution affects raster detail, including the visible edges of letters. The paper size, CSS layout and selectable text use the original coordinate system. Older builds may ignore this field.

For a batch within one trusted application, mount the charts once. Fetch independent datasets alongside the JS bundle where possible. The host implements `window.renderReport(id)`, clears its previous ready signal, updates all charts and tables, waits for fonts and paint, verifies the revision on every page, sets `window.ready` and resolves with that same revision string. Use a new revision for each job. The [benchmark host](../tools/tasks/dashboard.mjs) demonstrates this contract.

```js
import { openDashboardWorker } from './packaging/session.mjs'

// openReportTab returns {send, close} after mounting the app at this exact URL.
// send is a CDP function bound to the new tab. close releases that tab.
const worker = await openDashboardWorker(openReportTab, {
  url: 'https://school.example/reports', rasterDpi: 144, maxReports: 96,
})
try {
  for (const {id, version} of jobs) {
    const {pdf} = await worker.print({id, version})
    await verifyAndSave(pdf, id, version)
  }
} finally {
  await worker.close()
}
```

Run one job per worker at a time. Each worker owns one tab, closes it before opening its replacement and stops on an ambiguous result. A failed job is never replayed automatically. The worker checks the URL and revision before and after printing. Validate the exported pages separately. Use separate browser contexts across identities and close them on sign-out. A revision is a freshness check, never an authorization check.

### Selectable text and complex dashboards

For a trusted report URL, the SDK can launch **Chromium** for a single export. This requires Playwright Core and an installed Chrome or Chromium binary. The same SDK entry point works without the Cyclops binary. The application must clear `window.ready` before changes and set it to the expected version only after the final chart update. The helper checks the exact URL, visible marker and version before and after printing. It will not retry a navigation or switch engines.

```js
import { chromium } from 'playwright-core'
import { writeFile } from 'node:fs/promises'
import { printVectorReport } from './packaging/session.mjs'

const { pdf, protocol } = await printVectorReport(chromium, {
  executablePath: process.env.CHROME,
  url: 'https://school.example/reports/week/52',
  ready: '#revision', version: 'RUN-0482', http3: true,
})
await writeFile('report.pdf', pdf)
console.log(protocol)
```

Chromium prints HTML text and vector graphics where possible. Canvas charts and embedded bitmaps can remain raster images. `http3: true` enables QUIC negotiation. The protocol for the main document can still be HTTP/1.1 or HTTP/2. To use client authentication, omit `http3` and supply `clientCertificates: [{origin: 'https://school.example', cert, key}]` with PEM buffers from a trusted secret store. Playwright's certificate proxy uses TCP. Keep credentials out of URLs, page scripts, logs and WebDriver requests.

For interactive jobs, use `const job = await openBrowserJob(chromium, {engine: 'chromium', executablePath})`, work with `job.page` and call `await job.close()` in a finally block. Set `engine: 'cyclops'` and provide `bin` to use the native engine. Each call launches its own process with a fresh context. Use separate jobs for separate identities. The Chromium path requests the sandbox and site isolation. The native engine still shares one process across tabs inside a job.

To assemble a portable Chromium SDK folder, run `node tools/pack-reports.mjs tmp/reports` from a checkout. Open that new directory and run `npm install --ignore-scripts`. The included CLI uses Chrome under Program Files on Windows or the executable named by `CHROME`. It writes only a new file.

```sh
node tools/print-vector.mjs "https://school.example/reports/week/52" "#revision" "RUN-0482" report.pdf
```

### Local WebDriver

```js
import { chromium } from 'playwright-core'
import { startWebDriver } from './packaging/session.mjs'

const driver = await startWebDriver(chromium, {bin: './cyclops', maxSessions: 2})
console.log(driver.url)
// Point a trusted local client at driver.url. Call await driver.close() at shutdown.
```

The server listens on a random IPv4 loopback port. It has no authentication. Run it only on a trusted host and never forward the port. The host selects the engine. To use Chrome pass `{engine: 'chromium', executablePath: process.env.CHROME}`. Sessions are independent browser jobs. Delete each session when finished.

This WebDriver Classic subset supports status, new and delete session, HTTP(S) navigation, current URL, title, source, screenshot, CSS element lookup, element text, click and print (background and orientation). Unsupported capabilities and commands fail. It has no BiDi, actions API or general Selenium conformance guarantee.

### Reproduce the checks

- Run `CYCLOPS=./cyclops node tools/engine.mjs` against the native release build. Heap snapshots can contain sensitive page data. Keep them local.
- With Node 26, Playwright Core 1.66.1 and Chrome available, set `CHROME` to its absolute path and run `node tools/compat.mjs`. Add `CYCLOPS_BIN` to exercise both engines and `CHARTS_DIR` to use the [dashboard components](trials/dashboard.md). Set `REPORT_DIR` to an existing directory to save the two PDFs. With Poppler installed, set `VERIFY_PDF=1` to check every row, version, Vietnamese title and embedded Unicode fonts. The default fixture uses a small test canvas.
- With Python and aioquic 1.11.0 in a virtual environment, run `python tools/compat-network.py`. It creates temporary test certificates and local HTTPS and UDP servers. Only the test browser pins the temporary server key and forces the UDP origin. The production adapter has no certificate exceptions.

## MCP

Install the [release](../install.sh) or [build from source](../CONTRIBUTING.md#building). Choose the command for your client. Each registers a user-wide server with an absolute path. Substitute the path to your build if necessary.

```sh
bin="$HOME/.local/bin/cyclops"
claude mcp add --scope user cyclops -- "$bin" mcp --block-private-networks
codex mcp add cyclops -- "$bin" mcp --block-private-networks
opencode mcp add --global cyclops -- "$bin" mcp --block-private-networks
agy mcp add cyclops -- "$bin" mcp --block-private-networks
```

In a new session, check `claude mcp get cyclops`, `codex mcp get cyclops`, `opencode mcp list` or `agy mcp list`. Registration makes the tools available. To prefer them, add a rule to the client’s global instructions.

> Use Cyclops first for headless browsing and searching a known page. Use web search to discover URLs. Check the source before quoting it and close the tab when finished.

The commands above block localhost and private networks. For a trusted local app, run `cyclops fetch http://localhost:3000 --markdown` directly. The following examples use a client that can find `cyclops` on PATH.

[Cursor](https://cursor.com/docs/context/mcp) in .cursor/mcp.json

```json
{"mcpServers":{"cyclops":{"command":"cyclops","args":["mcp","--block-private-networks"]}}}
```

[OpenCode v2](https://opencode.ai/docs/mcp-servers/) in opencode.jsonc

```json
{"mcp":{"servers":{"cyclops":{"type":"local","command":["cyclops","mcp","--block-private-networks"]}}}}
```

For network-facing use review [security](security.md) and consider `--block-private-networks`. Use one process and one private profile folder per identity. Omit `--profile-dir` for short-lived jobs. Do not use valuable credentials. A persistent session needs access controls even after the browser stops.

## Find and quote a passage

Use Cyclops 0.14.1 or later and its matching SDK. Check `cyclops fetch --help` for `--query`. To search one URL without starting an MCP session, run the following command.

```sh
cyclops fetch https://example.com --query "documentation" --max-bytes 512 --block-private-networks
```

The CLI prints the same JSON body as MCP. `--max-bytes` controls its size. If `next` is a number, pass that number to `--from` with the same query. Each CLI invocation reloads the URL. For dynamic content or an interactive session, keep a tab open via MCP. When its schema lists `query`, supply the question on the first `open` to avoid an initial full read.

```json
{"url":"https://example.org/handbook","query":"When do overnight deliveries leave?","mainOnly":true}
```

On an open page use `read` with `page` and `query`. The body contains a ranked `passages` array of `{line,text}` and a `next` rank. To expand, repeat the same query and scope with `from` set to that rank. Stop at null. Line numbers start at one within the visible semantic text of the chosen region. A live page can change between reads.

Cyclops weights uncommon words and adjacent pairs locally. The default body budget is 13,500 UTF-8 bytes of JSON. Set `maxTokens` between 128 and 20,000 to change it. A passage has to fit whole. For a page over 1 MiB of semantic text or 20,000 lines, scope `read` with a CSS `target` or use `mainOnly`. A query accepts 1–64 words up to 1,024 bytes. Exact word matching can miss synonyms. Use a full read for exhaustive checks, especially before concluding that something is absent.

For a single extractive answer on an already open tab, pass the tab's CDP sender and an authorized model callback. The callback receives the question and selected page text. Inspect the data before sending private pages to a provider.

```js
import { answerPage } from './packaging/session.mjs'

const result = await answerPage(send, {
  url, question: 'When do overnight deliveries leave?', target: 'main', cite: true
}, ask)
if (result) console.log(result.quote, result.url, result.source.line, result.source.text)
```

With `cite: true`, the model must return a JSON pair such as `[17,"9 pm"]` using a line from the supplied passages. The SDK checks the quote on that line and reads the same scope again before returning it. A changed URL, different ranked view or interrupted read invalidates the citation. Changes outside the selected view can go undetected. Inspect the cited text to check that it actually supports the answer.

Omit `cite` for the original single-read behavior, which takes the first line containing the returned quote. Both modes make at most one model request. No matches, abstentions and unsupported answers return null. Browser and transport errors propagate. [Measured costs and misses](trials/passages/README.md)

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

## Group independent jobs

The [planner helpers](../packaging/planner.mjs) ship in the 0.14.1 SDK. Use them only for independent jobs in **one trusted workspace**. Keep identities, tenants and secrets separate. Sharing an origin alone cannot prevent prompt injection or data disclosure. Your model callback receives all goals and page observations together.

```js
import { semanticJob, planTogether, rememberVerified } from './packaging/session.mjs'

// Each entry has its own tab. Read the actual starting URL and semantic text.
const jobs = entries.map(({ url, goal, text }) => semanticJob(url, goal, text))
const proposals = await planTogether(jobs, ask) // ask(prompt) returns a JSON string
const first = proposals[0]
if (!first || !await approve(jobs[0], first)) throw Error('Needs review')
await entries[0].send('Cyclops.act', first)
const verified = await checkReport(entries[0], 'Class-01')
const lookup = rememberVerified(jobs[0], first, { verified, value: 'Class-01' })
const nextProposal = lookup(nextJob, 'Class-02')
```

Supply your own approval policy and independent result check. For a complete example using synthetic pages and a recorded response, run `CYCLOPS=./cyclops node tools/check-planner.mjs "$work"` after [preparing the fixtures](tasks.md#reproduce).

`planTogether` accepts one to eight jobs on one HTTP(S) origin. It returns proposals in job order. A declined or invalid command list yields `null` for that job. Malformed envelopes throw. The helpers never dispatch actions. Treat all proposed actions as untrusted, including exact labels for controls that may appear later. Check the current page and intended effect before each submission. Never retry a possible write automatically.

Keep the lookup function in memory within the same trust boundary. It checks the start URL, semantic observation, control marks and goal with one exact field substitution. A mismatch needs fresh review. A matching snapshot cannot establish that hidden page state is unchanged. Approve the new proposal and verify the new record independently.

### Plan actions from an instruction

Use the matching SDK and browser from 0.14.1 or later. Give the SDK a trusted URL for the attached tab and a plain-language instruction. Review the proposed controls and the values before dispatch. This example assumes the caller supplies a CDP session, an approval policy and a result check.

```js
import { goPlanner, planPage } from './packaging/session.mjs'

const send = (method, params) => session.send(method, params)
const ask = goPlanner({ key: process.env.OPENCODE_GO_API_KEY })
const seen = new Set() // keep only for this task
const proposal = await planPage(send, {
  url: 'https://portal.example/locations',
  goal: 'Find the offices in Oslo',
  seen,
}, async prompt => (await ask(prompt)).answer)

if (proposal && await approve(proposal)) {
  await send('Cyclops.act', proposal)
  await verifyLocations('Oslo')
}
```

The model sees the goal and page text, including visible control labels. Use an approved provider for that data. The SDK never executes the proposal. It accepts at most eight actions. Typed text must appear in the goal. A numerically valid choice can still be the wrong action. Check business intent and destination before approving it.

A null result means no proposal. A missing, clipped, repeated or unsupported view can stop before inference. For a large page, supply a trusted CSS selector in `target` to narrow the view, or adjust `maxTokens` (a UTF-8 byte budget from 128 to 20,000). A per-task `seen` set retains the goal and observations locally. Discard it after the task. Inspect progress before asking for another plan. A dispatch error can indicate partial execution. Never automatically replay a write.

[See the end-to-end test](trials/miniwob/README.md) or run `CYCLOPS=./cyclops node tools/check-page.mjs` without a model.

### Fill a new form from a record

Use the 0.14.1 browser and its matching SDK. If you already have a record, ask the model to match keys to visible fields. The model receives the key names, field labels, types and numbers. The SDK keeps the values out of the prompt. Labels can contain sensitive data, so review what the site exposes before using a remote model.

```js
import { planFields, goPlanner } from './packaging/session.mjs'

const ask = goPlanner({ key: process.env.OPENCODE_GO_API_KEY })
const proposal = await planFields(
  (method, params) => session.send(method, params),
  { url: 'https://portal.example/apply', record: { 'Họ': 'Nguyễn', 'Tên': 'An' } },
  async prompt => (await ask(prompt)).answer
)
if (proposal && await approveMapping(proposal)) {
  await session.send('Cyclops.act', proposal)
}
```

Supply a CDP session for the loaded tab, a trusted URL and your own approval function. Review the mapping before dispatch. The model can swap two valid fields. A page may transmit a value on the first keystroke. The proposed steps contain the actual record, so avoid logging them. Verify the business result separately.

The helper accepts one to eight nonempty single-line strings. It supports one group of empty, uniquely labeled text, email, URL, search, telephone or textarea fields. It can decline before inference if the browser lacks the feature or the form is ambiguous. A null proposal runs nothing. Invalid requests and transport errors can throw. During dispatch the browser checks the URL, marks, labels, types and values before continuing. Inspect any partial write before retrying. The helper never adds a submit step.

[Read the eight-template test](trials/fields/README.md) or run `CYCLOPS=./cyclops node tools/check-fields.mjs` without a model.

### Local form and counter actions

Use the browser and SDK from the same release, starting with 0.14.1. These helpers return a proposal. The application owns permission to submit, handling errors and checking the final result.

```js
import { bindForm, bindCounter } from './packaging/session.mjs'

// Use a CDP session attached to the tab. Supply the trusted starting URL.
const send = (method, params) => session.send(method, params)
const proposal = await bindForm(send, {
  url: 'https://school.example/reports', field: 'Class',
  value: 'Class-01', button: 'Search', follow: 'Open report',
})
if (proposal && await approve(proposal)) {
  await send('Cyclops.act', proposal)
  await verifyParcel('AB-521')
}
```

Use `bindCounter(send, { url, increment: 'Add ticket', suffix: 'tickets selected', to: 4, submit: 'Next' })` for a visible counter such as “1 tickets selected”. It allows one to seven increments. The browser checks progress after each click. Ambiguous controls, stale marks and unexpected counts interrupt the sequence.

A `null` proposal means nothing ran. Review all proposals before use. Once dispatch begins, an error can mean a partial write. Inspect the record before any retry. The browser checks observable controls and state. It cannot establish the business effect of a button.

Run `CYCLOPS=./cyclops node tools/check-binding.mjs "$work"` with the [local fixtures](tasks.md#reproduce) to exercise these paths without a model.

### Direct API planning

From a checkout of main, supply a Go key explicitly to the SDK. The benchmark's `--direct` flag also accepts the active account via `opencode auth export opencode-go` if the environment key is absent. That command only resolves credentials. Inference goes directly to the fixed [OpenCode Go endpoint](https://opencode.ai/docs/console/go/#endpoints).

```js
import { goPlanner, planTogether } from './packaging/session.mjs'

const askGo = goPlanner({ key: process.env.OPENCODE_GO_API_KEY })
const proposals = await planTogether(jobs, async prompt => {
  const { answer, input, output, listCost, allowance } = await askGo(prompt)
  console.log({ input, output, listCost, allowance })
  return answer
}, { compact: true })
```

Use a new planner for each independent conversation. The callback sends goals and observations to the provider. Never include credentials or sensitive page data. Compact mode assigns letters to each job's controls and binds a single quoted value or reference code from its goal. Unsupported input uses the full command format before making a request. Missing or unknown action letters invalidate a job. Review each proposal, especially future clicks, before dispatch. Never submit a write twice after an uncertain response.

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
