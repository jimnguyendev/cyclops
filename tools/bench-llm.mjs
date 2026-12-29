// node tools/bench-llm.mjs --ours PATH --model deepseek-v4.1-flash --smoke --out DIR
import { bindInstruction } from '../packaging/binding.mjs'
import { goPlanner } from '../packaging/go.mjs'
import { planTogether, semanticJob } from '../packaging/planner.mjs'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { once } from 'node:events'
import { paths, startServer, versionOf, sleep, tree, option, flag } from './bench-runtime.mjs'
import { serve, cheapest } from './tasks/pages.mjs'
import { observe } from './tasks/agent.mjs'
import { parse, plan, totals, completion, compare } from './tasks/decisions.mjs'

const model = option('--model')
const out = path.resolve(option('--out', path.join(os.tmpdir(), 'cyclops-llm')))
const names = option('--only', 'cyclops').split(',')
const replay = option('--replay')
const smoke = flag('--smoke') || (!!replay && !option('--cases'))
// A small crossover. Let every browser batch steps, with a fresh process per task.
const competitive = flag('--competitive')
const together = flag('--together')
const direct = flag('--direct')
const compact = flag('--compact')
const variant = flag('--variant')
const bindings = flag('--bindings')
if (bindings && (!direct || !compact || !names.includes('cyclops')))
  throw Error('--bindings needs Cyclops with --direct --together --compact')
if (variant && (!together || !direct || !compact)) throw Error('--variant needs --direct --together --compact')
const modes = option('--modes', competitive ? 'competitive' : 'brief').split(',')
const callCap = competitive ? 3 : 7
const modeFor = (name, mode) => competitive ? (name === 'cyclops' ? 'adaptive' : 'planned') : mode
const limit = smoke ? 3 : replay ? 35 : Number(option('--max-calls', 0))
const prices = { input: +option('--input', 0.15), output: +option('--output', 0.60), cache: +option('--cache', 0.003), cpu: +option('--cpu', 0) }
const cases = option('--cases', '').split(',').filter(Boolean)
const usesPlan = mode => ['steps', 'planned', 'adaptive'].includes(mode)
const orders = +option('--orders', 0)
if (flag('--help') || (!model && !replay)) {
  console.log('node tools/bench-llm.mjs (--replay FILE | --model GO_MODEL (--smoke | --max-calls N)) [--direct] [--ours FILE] [--only cyclops,chrome,...] [--competitive [--together [--compact [--variant] [--bindings]]] | --modes full,brief,planned,native,steps,adaptive] [--cases order,cart,editor] [--out DIR] [--editors DIR] [--orders 1..100] [--require-target] [--input 0.15 --output 0.60 --cache 0.003 --cpu 0]')
  process.exit(flag('--help') ? 0 : 1)
}
if ((compact && !together) || (direct && replay) || (replay ? !!model : !/^[a-z0-9.-]+$/.test(model)) || !Number.isSafeInteger(limit) || limit < 1 ||
    ((smoke || replay) && (names.length !== 1 || modes.length !== 1 || orders)) || !Number.isInteger(orders) || orders < 0 || orders > 100 ||
    new Set(names).size !== names.length || new Set(modes).size !== modes.length ||
    names.some(n => !Object.hasOwn(paths, n) || !fs.existsSync(paths[n])) ||
    (competitive ? !!(smoke || replay || orders || flag('--modes')) : modes.some(m => !['full', 'brief', 'planned', 'native', 'steps', 'adaptive'].includes(m) || ['native', 'steps', 'adaptive'].includes(m) && names.some(n => n !== 'cyclops'))) ||
    Object.values(prices).some(n => !Number.isFinite(n) || n < 0)) throw Error('Check model ID, call limit, binaries, modes, orders and prices')
if (flag('--require-target') && (replay || !modes.includes('native') || !modes.includes('adaptive'))) {
  throw Error('--require-target needs live native and adaptive modes')
}
const order = i => ['order', 'Track shipment AB-' + (420+i) + '. Enter the order number, search and follow Track parcel.', 'Parcel K' + (73+i) + ' Pickup at West Dock on Friday']
const allTasks = smoke ? [order(0)] : orders ? Array.from({ length: orders }, (_, i) => order(i)) : [
  order(variant ? 17 : 0),
  ['catalog', 'Click Show desks, then reserve the desk with the lowest dollar price.', 'Reserved ' + cheapest, 'Show desks'],
  ['inbox', 'Click Unresolved, open the Urgent ticket and resolve it.', 'Ticket 982 resolved', 'Unresolved'],
  variant ? ['cart', 'Add seats until exactly 5 seats are selected, then click Confirm.', 'Receipt for 5 seats at $175'] :
    ['cart', 'Add seats until exactly 3 seats are selected, then click Confirm.', 'Receipt for 3 seats at $105'],
  variant ? ['editor', 'Type exactly "Café in Đà Nẵng" into the editable field, then click Save note.', 'Saved Café in Đà Nẵng'] :
    ['editor', 'Type exactly "Release notes for Hà Nội" into the editable field, then click Save note.', 'Saved Release notes for Hà Nội'],
]
const tasks = cases.length ? allTasks.filter(([page]) => cases.includes(page)) : allTasks
if (cases.length && (smoke || orders || tasks.length !== cases.length)) throw Error('Use distinct fixture names with --cases')
if (together && (!competitive || tasks.length < 2 || tasks.length > 5 || limit < names.length))
  throw Error('--together needs --competitive, 2 to 5 jobs and at least one call per browser')
const system = 'Choose ONE action on this web page. Reply only CLICK e1 or TYPE e1 some text using the correct control ID. Use TYPE only on an empty text field. Use CLICK for buttons and links. If the page is clipped and you need more, reply MORE. No quotes or explanation.'
const sequencePrompt = 'Return a short action plan, one command per line, up to 8. TYPE e1 some text is only for a field. For a button use CLICK e2. Repeat a click on separate lines for multiple increments. A disabled button can be clicked by name once enabled. CLICK_LABEL Some name clicks a unique button or link by its exact name from the goal, even if it only appears after earlier steps. Use the actual marks and names. Include every predictable step. Stop before a decision needs new information. Only the last step may navigate. If clipped and you need more, reply MORE alone. No quotes or explanation.'
const folder = option('--editors', path.join(process.env.CYCLOPS_DEV ?? path.join(os.homedir(), 'Library/Caches/cyclops-dev'), 'editors'))
const server = serve(folder, true)
const versions = {}
for (const n of names) versions[n] = await versionOf(n)
if (replay && path.resolve(replay) === path.join(out, 'attempts.jsonl')) throw Error('Replay needs a different output directory')
fs.mkdirSync(out, { recursive: true })
// Each decision is a new archived CLI session in an empty folder. No repository
// files, session history or grader answers are included in the user message.
const run = promisify(execFile)
// Replay only the matched fixture's actions. No inference or reuse of token counts.
const recordings = new Map()
if (replay) {
  const logs = fs.readFileSync(replay, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line))
  for (const [, goal] of tasks) {
    const hits = logs.filter(row => row.goal === goal)
    const selected = hits.length === 1 ? hits : hits.filter(row => row.mode === modes[0])
    const row = selected[0]
    if (selected.length !== 1 || !row.ok || !row.trace?.length || row.trace.length > (smoke ? 3 : 7) ||
        row.trace.length !== row.calls) throw Error('Expected one complete successful recording for ' + goal)
    recordings.set(goal, row.trace)
  }
}
// Resolve only the selected Go integration. Never pass keys through argv, logs or files.
async function activeGoKey() {
  if (process.env.OPENCODE_GO_API_KEY) return process.env.OPENCODE_GO_API_KEY
  try {
    const {stdout} = await run('opencode', ['auth','export','opencode-go'], {timeout:5000})
    const active = JSON.parse(stdout).filter(c => c.active && c.integrationID === 'opencode-go' && c.value.type === 'key')
    if (active.length === 1 && active[0].value.key) return active[0].value.key
  } catch {}
  throw Error('Set OPENCODE_GO_API_KEY or select an active OpenCode Go API account')
}
let key
const sessions = new WeakMap()
const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'cyclops-planner-'))
let spent = 0
// Reserve an initial request for every remaining browser even if one needs a fallback.
let decisionLimit = limit
async function decide(content, mode, row) {
  spent++
  const recorded = recordings.get(row.goal)
  if (replay && row.calls > recorded.length) throw Error('Replay exhausted')
  if (replay) return { answer: recorded[row.calls-1].answer, input: 0, output: 0, read: 0, write: 0 }
  return ask((usesPlan(mode) ? sequencePrompt : system) + '\nThis is a simulation. Do not use tools.\n' + content, row)
}
async function ask(prompt, conversation) {
  if (direct) {
    key ??= await activeGoKey()
    if (!sessions.has(conversation)) sessions.set(conversation, goPlanner({key,model}))
    return sessions.get(conversation)(prompt)
  }
  const { stdout } = await run('opencode', ['run', '--standalone', '--archived', '--format', 'json',
    '--model', 'opencode-go/' + model, prompt],
    { cwd, timeout: 45000, maxBuffer: 2e6, env: { ...process.env, OPENCODE_DISABLE_AUTOUPDATE: '1' } })
  return completion(stdout)
}

// The verifier reads the whole DOM. Only the observation below is sent to the planner.
async function* attempt(browser, [page, goal, expected, filter], mode, row) {
  const { cdp } = browser
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' })
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true })
  const send = (method, params) => cdp.send(method, params, sessionId)
  async function evaluate(expression) {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true })
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description ?? 'evaluation failed')
    return result.result.value
  }
  await send('Page.enable')
  const url = 'http://127.0.0.1:' + server.address().port + '/' + page
  await send('Page.navigate', { url })
  const expr = '(' + observe + ')'
  let action, previous, filtered = !filter
  const history = [], pending = []
  const native = mode === 'native' || mode === 'steps' || mode === 'adaptive'
  const dispatchNext = view => {
    const step = pending.shift()
    const i = step.label ? view.controls.indexOf(step.label) : Number(step.target.slice(1)) - 1
    if (i < 0 || (step.label ? view.controls.lastIndexOf(step.label) !== i : view.controls[i] !== step.original)) {
      throw Error('Missing, ambiguous or replaced control')
    }
    return { do: step.text === undefined ? 'click' : 'type', target: 'e' + (i + 1), text: step.text, label: view.controls[i] }
  }
  for (;;) {
    if (action && !action.dispatched && action.do !== 'read') {
      row.dispatches += action.do === 'type' ? 2 : 1
      await evaluate(expr + '(' + JSON.stringify({ ref: Number(action.target.slice(1))-1, type: action.do === 'type' ? 'focus' : 'click' }) + ',false,true)')
      if (action.do === 'type') await send('Input.insertText', { text: action.text })
    }
    // Poll for a change on asynchronous forms, React, navigations and the ticket POST.
    // Allow the same load window for a new document as for the initial one.
    // A ready but unchanged page needs only a short wait for an async response.
    const since = Date.now()
    let state
    do {
      try {
        state = await evaluate('document.readyState === "complete" && document.body && document.body.innerText.trim() && [' + expr + '(null,false,true), document.querySelector("input")?.value || "", location.pathname]')
        if (Array.isArray(state) && (!action || action.do === 'read' || JSON.stringify(state) !== previous)) break
      } catch { state = null }
      await sleep(12)
    } while (Date.now() - since < (action && Array.isArray(state) ? 450 : 2500))
    if (!Array.isArray(state)) throw Error('page unavailable')
    const [view, value] = state
    if (action && action.do === 'click' && (action.label ?? row.trace.at(-1).label) === filter && !view.text.includes('Lamps') &&
        (page === 'catalog' ? view.controls.length === 61 : view.controls.length === 41)) filtered = true
    if (pending.length) {
      if (state[2] !== '/' + page) throw Error('Unexpected navigation before the last step')
      previous = JSON.stringify(state)
      action = dispatchNext(view)
      continue
    }
    if (view.text === expected && filtered) { row.ok = true; return }
    if (row.shared && (row.shared.steps || row.dispatches)) throw Error('Unverified after dispatch, no automatic resubmission')
    if (spent >= decisionLimit || row.calls + Number(!!row.shared) >= callCap || !view.controls.length) throw Error('goal unmet: ' + view.text.slice(0, 90))
    const stale = previous === JSON.stringify(state) && action?.do !== 'read'
    if (stale && history.length > 1 && history.at(-1) === history.at(-2)) throw Error('repeated action without progress')
    if (stale) row.retries++
    previous = JSON.stringify(state)
    let observation, refs, clipped
    const bound = bindings && native && !row.shared ? await bindInstruction(send,{url,goal}) : null
    if (bound) {
      observation = ''
      refs = []
    } else if (native) {
      const query = mode === 'adaptive' && !row.more
        ? { do: 'read', as: 'semantic', maxTokens: 512 }
        : { do: 'read', brief: !row.calls }
      const result = await send('Cyclops.act', query)
      observation = result.page.text
      refs = [...observation.matchAll(/\{(e\d+)\}/g)].map(m => m[1])
      clipped = observation.includes('read without brief') || observation.includes('(more: from=')
    } else {
      const shown = (mode === 'brief' || mode === 'planned') && !row.calls ? await evaluate(expr + '(null,true,true)') : view
      refs = shown.controls.map((_, i) => 'e' + (i+1))
      observation = shown.text + '\n' + shown.controls.map((c, i) => (shown.fields[i] ? 'TYPE ' : 'CLICK ') + refs[i] + ' ' + c).join('\n')
      if (value) observation += '\nField value: ' + value
      clipped = shown.truncated
    }
    const content = 'Goal: ' + goal + '\nPrevious actions: ' + history.join(', ') +
      (stale ? ' (last action invalid or no change)' : '') + '\nPage:\n' + observation + (clipped ? '\n[clipped]' : '') + '\nNext action:'
    if (together && !row.shared) {
      const job = native ? semanticJob(url, goal, observation) : {
        url, goal, observation, controls: refs.map((target,i) => ({target, kind: view.fields[i] ? 'field' : 'click'})),
      }
      // Pause before any writes. A joint response can only use the marks in this job.
      const proposal = yield {job,bound}
      if (bound) row.binding = bound.counter ? 'counter' : 'form'
      row.shared = { observation, steps: proposal?.steps ?? null }
      if (proposal) {
        const last = proposal.steps.at(-1)
        if (native) {
          row.dispatches++
          await send('Cyclops.act', proposal)
          action = { do: last.text === undefined ? 'click' : 'type', dispatched: true, label: last.label ?? '' }
        } else {
          for (const step of proposal.steps) pending.push({ ...step, original: step.target && view.controls[Number(step.target.slice(1))-1] })
          action = dispatchNext(view)
        }
        continue
      }
      // A declined proposal made no changes. Ask separately, under the same cap.
      if (spent >= decisionLimit) throw Error('Call cap reached before separate planning')
    }
    const start = performance.now()
    row.calls++
    const result = await decide(content, mode, row)
    row.modelMs += performance.now() - start
    row.input += result.input
    row.output += result.output
    history.push(result.answer)
    action = usesPlan(mode) ? plan(result.answer, refs, clipped, goal) : parse(result.answer, refs, clipped)
    if (mode === 'adaptive' && !row.more && action?.steps) {
      // A correction costs another decision. Reject the entire plan before
      // dispatch, never retry a possibly executed write.
      const fields = new Set([...observation.matchAll(/(?:field|choice) \[[^\n]*?\]\{(e\d+)\}/g)].map(m => m[1]))
      if (action.steps.some(s => s.text !== undefined && !fields.has(s.target))) {
        history[history.length - 1] += ' (rejected before execution: TYPE requires a field)'
        action = undefined
      }
    }
    if (action?.do === 'read') row.more++
    if (native && action && action.do !== 'read') {
      // Match native marks to controls by using the browser to dispatch the action.
      const last = action.steps?.at(-1) ?? action
      const label = last.label ?? observation.split('{' + last.target + '}')[0].split('[').at(-1).split(']')[0]
      row.trace.push({ ...result, label, observation, steps: action.steps })
      row.dispatches++
      await send('Cyclops.act', action)
      action = { do: last.text === undefined ? 'click' : 'type', dispatched: true }
    } else if (mode === 'planned' && action?.steps) {
      row.trace.push({ ...result, observation, steps: action.steps })
      for (const step of action.steps) pending.push({ ...step, original: step.target && view.controls[Number(step.target.slice(1))-1] })
      action = dispatchNext(view)
    } else {
      const label = action?.target && view.controls[Number(action.target.slice(1))-1]
      row.trace.push({ ...result, label, observation })
    }
  }
}

function newRow(name, mode, [page,goal]) {
  return { name, mode, page, goal, replay: !!replay, dispatches: 0, ok: false, calls: 0, retries: 0, more: 0,
    input: 0, output: 0, modelMs: 0, cpu: 0, trace: [] }
}
const rows = []
const batches = []
async function group(name, log) {
  if (spent >= limit) throw Error('Incomplete comparison: call cap')
  const active = []
  const start = performance.now()
  try {
    for (const task of tasks) {
      const mode = modeFor(name, 'competitive')
      const browser = await startServer(name, [])
      const row = newRow(name, mode, task)
      const driver = attempt(browser, task, mode, row)
      const entry = { row, browser, driver }
      active.push(entry)
      const ready = await driver.next()
      if (ready.done) throw Error('No initial observation')
      Object.assign(entry,ready.value)
    }
    const pending = active.filter(a => !a.bound)
    const batch = { name, pages: pending.map(a => a.row.page) }
    const began = performance.now()
    let proposals = []
    try {
      if (pending.length) {
        proposals = await planTogether(pending.map(a => a.job), async prompt => {
          spent++
          batch.usage = await ask(prompt, batch)
          batch.modelMs = performance.now() - began
          return batch.usage.answer
        }, {compact})
      }
    } catch (error) {
      if (!batch.usage) throw error
      // The model was billed even if its entire response was malformed.
      batch.error = 'Invalid shared response'
      proposals = pending.map(() => null)
    }
    batches.push(batch)
    for (const [i,{row,browser,driver}] of active.entries()) {
      try {
        await driver.next(active[i].bound ?? proposals.shift())
      } catch (error) {
        row.error = error.message
      }
      row.ms = performance.now() - start
      row.cpu = (await tree(browser.child.pid)).reduce((n,p) => n + p.cpu, 0)
      await browser.stop()
      active[i].browser = null
      rows.push(row)
      fs.appendFileSync(log, JSON.stringify(row) + '\n')
      if (row.calls !== row.trace.length) throw Error(row.error || 'Incomplete decision')
      console.log(name, row.page, row.ok, row.error ?? '')
    }
    batch.ms = performance.now() - start
    fs.appendFileSync(path.join(out, 'plans.jsonl'), JSON.stringify(batch) + '\n')
  } finally {
    await Promise.all(active.map(a => a.browser?.stop()))
  }
}
try {
  const meta = { date: new Date(), cpu: os.cpus()[0].model, versions, model, provider: replay ? 'offline replay' : 'opencode-go', transport: replay ? 'replay' : direct ? 'direct' : 'cli', limit, callCap, smoke, together, compact, inlineActions: compact, variant, bindings, system, sequencePrompt, modes, prices, orders, cases: tasks.map(t => t[0]) }
  fs.writeFileSync(path.join(out, 'meta.json'), JSON.stringify(meta, null, 2))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const log = path.join(out, 'attempts.jsonl')
  fs.writeFileSync(log, '')
  if (together) {
    fs.writeFileSync(path.join(out, 'plans.jsonl'), '')
    for (const [i,name] of names.entries()) {
      decisionLimit = limit - (names.length - i - 1)
      await group(name, log)
    }
  }
  // Alternate which mode receives the first prompt of each pair.
  function orderFor(index) {
    const shift = competitive ? Math.floor(index * names.length / tasks.length) : 0
    return names.slice(shift).concat(names.slice(0, shift))
  }
  suite: for (const [index, task] of (together ? [] : tasks).entries()) for (const requested of index % 2 ? [...modes].reverse() : modes) for (const name of orderFor(index)) {
    const mode = modeFor(name, requested)
    if (spent >= limit) break suite
    const [page] = task
    const row = newRow(name, mode, task)
    let browser
    const start = performance.now()
    try {
      browser = await startServer(name, [])
      await attempt(browser, task, mode, row).next()
    } catch (error) {
      row.error = error.message
    } finally {
      row.ms = performance.now() - start
      if (browser) {
        try {
          const processes = await tree(browser.child.pid)
          row.cpu = processes.reduce((n, p) => n + p.cpu, 0)
        } finally { await browser.stop() }
      }
    }
    rows.push(row)
    fs.appendFileSync(log, JSON.stringify(row) + '\n')
    if (row.calls > row.trace.length) throw Error(row.error || 'Incomplete model response')
    console.log(name, mode, page, row.ok, row.input, row.output, row.trace.map(t => t.answer).join(' | '), row.error ?? '')
  }
  const planned = tasks.length * modes.length * names.length
  if (rows.length < planned) console.warn('Call cap reached. Only ' + rows.length + ' of ' + planned + ' attempts ran.')
  if (replay && (rows.length !== planned || rows.some(r => !r.ok || r.calls !== recordings.get(r.goal).length))) throw Error('Replay failed or decisions left unused')
  if (competitive && rows.length !== planned) throw Error('Incomplete browser comparison')
  const summary = replay ? rows.map(r => ({ page: r.page, replay: true, ok: r.ok, decisions: r.calls, dispatches: r.dispatches })) : names.flatMap(name => modes.map(requested => {
    const mode = modeFor(name, requested)
    const attempts = rows.filter(r => r.name === name && r.mode === mode)
    const batch = batches.find(b => b.name === name)
    return { name, mode, ...totals(attempts, prices, batch),
      freshUsdPerSuccess: totals(attempts, { ...prices, cache: prices.input }, batch).scenarioUsdPerSuccess }
  }))
  fs.writeFileSync(path.join(out, 'summary.json'), JSON.stringify(summary, null, 2))
  console.table(summary)
  if (!replay && modes.includes('native') && modes.includes('adaptive')) {
    const report = compare(rows, tasks.map(t => t[1]), prices)
    fs.writeFileSync(path.join(out, 'comparison.json'), JSON.stringify(report, null, 2))
    console.log(report)
    if (flag('--require-target') && !report.passed) process.exitCode = 1
  }
} finally {
  server.close()
  fs.rmSync(cwd, { recursive: true, force: true })
}
