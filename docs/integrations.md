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
  url: 'https://school.example/reports', rasterDpi: 144, vector: true, maxReports: 96,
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

Use Node 22+ with the current Cyclops binary. Each report job starts a separate Cyclops process and uses Node's built-in WebSocket client. Pass the options directly to the SDK. The previous leading Playwright argument has been removed. The SDK rejects options for another browser. See [restricted report transports](#restricted-report-transports) for HTTP/3 and client certificates.

```js
import { writeFile } from 'node:fs/promises'
import { printVectorReport } from './packaging/session.mjs'

const { pdf, protocol } = await printVectorReport({
  bin: './cyclops',
  url: 'https://school.example/reports/week/52',
  ready: '#revision', version: 'RUN-0482', rasterDpi: 144,
})
await writeFile('report.pdf', pdf, {flag: 'wx', mode: 0o600})
console.log(protocol)
```

Clear `window.ready` before each change. Set it to the exact revision string after the final chart update. The helper checks the URL, visible marker, fonts and revision before and after printing. It discards stale output and never replays the navigation.

Use `vector: true` in `exportDashboard`, `createDashboardPrinter`, `openDashboardWorker` or CDP `Page.printToPDF`. The CLI accepts `--pdf-options '{"vector":true,"rasterDpi":144}'`. This mode is enabled by `printVectorReport` and opt-in elsewhere. Cyclops draws solid shapes and reusable glyph outlines, with a separate text layer for search and copy. Charts painted to canvas and other bitmap regions remain raster. Unsupported effects or complexity limits can rasterize a whole sheet. Compare both output modes on representative reports before choosing one for file size.

To build a standalone SDK folder, run `CYCLOPS_BIN=./cyclops node tools/pack-reports.mjs tmp/reports`. Run the following from the new folder.

```sh
export CYCLOPS_BIN="$PWD/cyclops"
node tools/compat.mjs
node tools/print-vector.mjs "https://school.example/reports/week/52" "#revision" "RUN-0482" report.pdf
```

### Separate report processes

Use one process per configured application origin for a batch that spans multiple sites. Each application must provide the same `window.renderReport(id)` and `window.ready` contract described above. Use separate pools for different identities on one origin.

```js
import { openDashboardSites } from './packaging/session.mjs'

const sites = await openDashboardSites([
  {url: 'https://school.example/reports', maxReports: 96},
  {url: 'https://training.example/dashboard'},
], {bin: './cyclops'})
try {
  const outputs = await Promise.all([
    sites.print('https://school.example', {id: 7, version: 'RUN-0007'}),
    sites.print('https://training.example', {id: 8, version: 'RUN-0008'}),
  ])
  // Verify the contents of outputs[0].pdf and outputs[1].pdf before release.
} finally {
  await sites.close()
}
```

The pool supports up to eight distinct origins, one in-flight job per origin. Each defaults to vector output with 144 dpi raster regions. A stale revision retires that process. Other origins can continue. After the configured number of reports, the next request starts a fresh process. Frames and popups opened by an app can still share its process. This API provides separation between jobs, with no browser-wide isolation of cross-site frames.

### Native fetch

For a trusted, self-contained report, the standalone executable can use HTTP/3, client authentication or both. The following invocation sends the certificate over QUIC. Omit `--http3` to use the certificate over HTTP/1.1. Omit both client files for ordinary verified HTTP/3.

```sh
cyclops fetch https://reports.example.org/weekly --http3 \
  --client-cert client-chain.pem --client-key client-key.pem \
  --ca-file reports-ca.pem --timeout 15000 --pdf weekly.pdf
```

Use an unencrypted PEM private key and limit local access to its owner. The CLI reads the files before entering its sandbox. The optional CA bundle supplies the trust roots for this transport. Without a bundle, libcurl uses its default roots. Use a direct network route. The host must have an OpenSSL build of libcurl with the requested features. On Apple Silicon install Homebrew `curl`. On Linux the loader uses `libcurl.so.4`. HTTP/3 requires libcurl 7.88 or later with HTTP/3 enabled. The build tested on macOS used curl 8.24.0.

The network loop checks the origin and applies `--block-private-networks` when requested. Each read pins an IPv4 peer, checks the TLS server name and certificate, and accepts only same-origin GETs with uncompressed 2xx responses of at most 16 MiB each. Resources load sequentially in this mode. No cookies, custom request headers, redirects, proxy or protocol fallback. Requests outside the selected origin fail. Check readiness before relying on report content, since a missing subresource need not stop a page from printing.

### Restricted report transports

For trusted, self-contained HTTPS report applications, pass **one** of the following options to `printVectorReport` or `withVerifiedPage`. These paths are limited to same-origin GET requests, uncompressed 2xx responses up to 16 MiB each, and eight concurrent requests. The SDK intercepts requests on the report tab. It does not forward cookies, authorization headers, POSTs or redirects. Do not rely on this as a network sandbox for untrusted content or popups.

- `http3: {bin: '/absolute/path/to/cyclops-h3', caFile: '/path/to/ca.pem'}` selects the optional [Blood HTTP/3 reader](../native/h3/README.md) over IPv4. Omit the CA file for default trust. The SDK gets the negotiated protocol from the reader. There is no Alt-Svc discovery or TCP retry.
- `clientCertificates: [{origin: 'https://school.example', cert, key, ca}]` uses the Node SDK's built-in HTTPS client for TLS with client authentication over HTTP/1.1. Supply PEM buffers loaded by the trusted host. The CA is optional. Keep keys out of URLs, command lines and the page. The certificate applies only to the exact configured origin, including the port.

These SDK options remain separate from the in-process CLI flags. Normal browser sessions and the reusable site pool continue to use HTTP/1.1 and HTTP/2.

### Local WebDriver

```js
import { startWebDriver } from './packaging/session.mjs'

const driver = await startWebDriver({bin: './cyclops', maxSessions: 2})
console.log(driver.url)
// Point a trusted local client at driver.url. Call await driver.close() at shutdown.
```

The server listens on a random IPv4 loopback port without authentication. Keep it on a trusted host and never forward the port. Use `browserName: 'cyclops'` and delete each session when finished. Each session owns its own Cyclops process.

This WebDriver Classic subset supports status, new and delete session, HTTP(S) navigation, current URL, title, source, screenshot, CSS element lookup, element text, click and print (background and orientation). Unsupported capabilities and commands fail. It has no BiDi, actions API or general Selenium conformance guarantee.

### Reproduce the checks

Run `CYCLOPS_BIN=./cyclops node tools/compat.mjs` for WebDriver, stale report rejection and two concurrent three-page exports. Set `VERIFY_PDF=1` to verify text and bitmap placement with Poppler. Supply `CHARTS_DIR` containing the dashboard benchmark's charts.js and charts.css to replace the small fixture. Set `REPORT_DIR` to an existing private directory to retain the files.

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

## Verified page sessions

```js
import { withVerifiedPage } from './packaging/session.mjs'

const title = await withVerifiedPage({
  bin: './cyclops', url: 'https://school.example/reports', ready: '#revision',
}, page => page.title())
```

For manual lifecycle control, use `const job = await openBrowserJob({bin: './cyclops'})` and call `await job.close()` in a finally block. The page exposes `goto`, `evaluate`, `element`, `send`, `screenshot` and `pdf`. The SDK has no automatic engine switch. A separate Playwright client can [connect over CDP](../README.md#drive-it-with-puppeteer-or-playwright) if needed.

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
- `CYCLOPS_BIN=./cyclops node tools/session.mjs` checks job isolation, recovery, export limits, missing binaries and a lost acknowledgement after a POST.
- [Local React and Quill tasks](tasks.md) test interaction. [Public site text checks](benchmarks.md) for Next.js and Vue documentation do not establish that every hydrated app works. Record app version, selector, engine, elapsed time, failure reason and final verification per integration. Keep private URLs and page content out of shared reports.
