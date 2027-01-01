// Render the same static tables for GitHub, the no-JS site and its interactive comparison.
import assert from 'node:assert/strict'
import { totals } from './tasks/decisions.mjs'
import { readFileSync, writeFileSync } from 'node:fs'

const read = path => readFileSync(path, 'utf8')
const names = ['Cyclops', 'Blood Browser', 'Lightpanda', 'obscura', 'moli', 'Chrome headless shell', 'Chrome']
const keys = ['cyclops','bloodbrowser','lightpanda','obscura','moli','headlessshell','chrome']
const { meta, results } = JSON.parse(read('docs/trials/browser.json'))
const scripted = JSON.parse(read('docs/trials/tasks.json'))
// Every column of a table comes from one session, so a new release needs a new run of all seven.
const versionOf = text => text.trim().split(' ').at(-1)
const measured = versionOf(results.cyclops.version)
for (const versions of [Object.fromEntries(keys.map(key => [key, results[key].version])), scripted.meta.versions]) {
  for (const key of keys) assert.equal(versionOf(versions[key]), versionOf(results[key].version), 'Two versions of ' + key)
}
const labels = keys.map((key,i) => names[i] + ' ' + versionOf(results[key].version))

function middle(samples) {
  assert.ok(samples.length > 0 && samples.every(Number.isFinite))
  const sorted = samples.toSorted((a,b) => a-b), half = Math.floor(sorted.length/2)
  return (sorted[half] + sorted[sorted.length - 1 - half]) / 2
}
// bench-tasks.mjs, one line per attempt.
function attempts(suite, key, kind) {
  const rows = scripted.rows.filter(r => r.suite === suite && r.name === key && (!kind || r.kind === kind))
  const pages = new Set(rows.map(r => r.page)).size
  assert.equal(rows.length, scripted.meta.rounds * pages, 'Missing attempts for ' + key)
  return rows
}
function whole(suite, key, field, unit, otherwise) {
  const rows = attempts(suite, key)
  return rows.every(r => r.passed) ? middle(rows.map(r => r[field])).toFixed(1) + ' ' + unit : otherwise
}
const missing = { lightpanda: 'Outside scope', obscura: 'No searchable text' }
const jobs = [
  ['Lookup + PNG + PDF', ...keys.map(key => whole('proof', key, 'ms', 'ms', missing[key] ?? 'Failed'))],
  ['10 orders', ...keys.map(key => whole('ten', key, 'ms', 'ms', 'Failed'))],
  ['25 orders', ...keys.map(key => whole('twentyfive', key, 'ms', 'ms', 'Failed'))],
  ['RAM for 10 orders', ...keys.map(key => whole('ten', key, 'footprintMB', 'MB', 'Failed'))],
  ['RAM for 25 orders', ...keys.map(key => whole('twentyfive', key, 'footprintMB', 'MB', 'Failed'))]
]
function share(key, kind) {
  const rows = attempts('full', key, kind), passed = rows.filter(r => r.passed).length
  return passed + '/' + rows.length + ' · ' + (passed ? (rows.reduce((sum,r) => sum + r.ms, 0) / passed).toFixed(1) : '—')
}

const browser = []
const ms = v => v.toFixed(v < 100 ? 1 : 0) + ' ms', mb = v => v.toFixed(1) + ' MB'
for (const [run,label] of [
  ['coldText', 'Start to text'], ['large', '5,000 elements'], ['largeText', 'Large page text'],
  ['app', '2,000 rows'], ['compute', 'JS computation'], ['serve', 'First CDP reply']
]) browser.push([label, ...keys.map(key => {
  const samples = results[key].runs[run]
  assert.ok(samples.length === meta.runs && samples.every(r => r.ok), 'A failed run of ' + run + ' in ' + key)
  return ms(middle(samples.map(r => r.wallMs)))
})])
browser.push(['Peak RSS, large page', ...keys.map(key => mb(middle(results[key].runs.large.map(r => r.rss / 1e6))))])
browser.push(['10 open pages', ...keys.map(key => {
  const samples = results[key].runs.memory.map(r => r.ten.footprint).filter(v => v > 0)
  assert.ok(samples.length > meta.treeRuns / 2, 'Too few memory samples of ' + key)
  return mb(middle(samples) / 1e6)
})])
browser.push(['Install size', ...keys.map(key => mb(results[key].sizes.install / 1e6))])

function markdown(head, rows) {
  return [head, head.map((_,i) => i ? '---:' : '---'), ...rows].map(row => '| ' + row.join(' | ') + ' |').join('\n')
}
function html(rows) {
  const head = ['Task', ...names.map(n => n.replace('headless shell','shell'))]
  return ['<thead><tr><th>' + head.join('</th><th>') + '</th></tr></thead>', '<tbody>',
    ...rows.map(([name,ours,...rest]) => '  <tr><td>' + name + '</td><td class="ours">' + ours + '</td><td>' + rest.join('</td><td>') + '</td></tr>'),
    '</tbody>'].join('\n')
}
function update(path, blocks) {
  const old = read(path)
  let text = old
  for (const [key,content] of Object.entries(blocks)) {
    const start = '<!-- ' + key + ' -->', end = '<!-- /' + key + ' -->'
    const from = text.indexOf(start), to = text.indexOf(end)
    assert.ok(from >= 0 && to > from)
    const indent = text.slice(text.lastIndexOf('\n', from) + 1, from)
    text = text.slice(0, from) + [start, ...content.split('\n')].join('\n' + indent) + '\n' + indent + text.slice(to)
  }
  if (old === text) return
  assert.ok(!process.argv.includes('--check'), path + ' has stale benchmark tables')
  writeFileSync(path, text)
}
const lines = path => read(path).trim().split('\n').map(line => JSON.parse(line))
// The older trial through the OpenCode CLI, one attempt per task or five.
function planned(dir) {
  const trial = JSON.parse(read(dir + '/meta.json')), records = lines(dir + '/attempts.jsonl'), rounds = trial.rounds ?? 1
  assert.deepEqual(trial.cases, ['order','cart','editor'])
  assert.equal(records.length, keys.length * trial.cases.length * rounds)
  return markdown(['Browser','Verified','Model calls','USD/success, all input fresh','USD/success, observed cache'], keys.map((key,i) => {
    const rows = records.filter(r => r.name === key)
    for (const name of trial.cases) assert.equal(rows.filter(r => r.page === name).length, rounds)
    assert.ok(rows.every(r => !r.replay && r.calls > 0 && r.calls <= trial.callCap && r.calls === r.trace.length))
    assert.ok(rows.every(r => r.mode === (key === 'cyclops' ? 'adaptive' : 'planned')))
    const cached = totals(rows, trial.prices), fresh = totals(rows, { ...trial.prices, cache: trial.prices.input })
    return [names[i] + ' ' + trial.versions[key].split(' ').at(-1), cached.ok + '/' + rows.length, cached.calls,
      '$' + fresh.scenarioUsdPerSuccess.toFixed(6), '$' + cached.scenarioUsdPerSuccess.toFixed(6)]
  }))
}
// The trial through the MCP server of each browser. Failed attempts are paid for too.
const drivers = { cyclops: 'Cyclops', playwright: 'Playwright MCP, Chrome', obscura: 'obscura', moli: 'moli, Playwright MCP', bloodbrowser: 'Blood Browser', devtools: 'Chrome DevTools MCP', lightpanda: 'Lightpanda' }
function agents(split) {
  const trial = JSON.parse(read('docs/trials/mcp/' + split + '/meta.json')), records = lines('docs/trials/mcp/' + split + '/attempts.jsonl')
  const tasks = Object.keys(trial.tasks), { prices } = trial
  const score = key => {
    const rows = records.filter(r => r.name === key), sum = f => rows.reduce((n,r) => n + f(r), 0), ok = sum(r => r.ok)
    for (const task of tasks) assert.equal(rows.filter(r => r.task === task).length, trial.rounds, key + ' lacks an attempt at ' + task)
    assert.ok(rows.every(r => r.calls > 0 && r.calls === r.trace.length && !r.error))
    const usd = cache => 1000 * (sum(r => (r.input - r.cached) * prices.input + r.cached * cache + r.output * prices.output) / 1e6 + sum(r => r.cpu) * prices.cpu) / ok
    return { done: ok + '/' + rows.length, calls: (sum(r => r.calls) / rows.length).toFixed(1), input: Math.round(sum(r => r.input) / rows.length).toLocaleString('en-US'), fresh: usd(prices.input), cached: usd(prices.cache) }
  }
  const mine = score('cyclops'), money = (v,base) => '$' + v.toFixed(2) + (v === base ? '' : ' (' + (v / base).toFixed(1) + '×)')
  return Object.entries(drivers).map(([key,name]) => {
    const s = score(key)
    return [name, s.done, s.calls, s.input, money(s.fresh, mine.fresh), money(s.cached, mine.cached)]
  })
}
const paid = ['Browser','Verified','Calls per task','Input tokens per task','USD per 1,000, no cache','USD per 1,000, cache as observed']
const unseen = agents('unseen'), cost = markdown(paid, unseen)
const ours = ['Cyclops ' + measured, ...names.slice(1)]
update('docs/agent-cost.md', { cost, tuned: markdown(paid, agents('tuned')), once: planned('docs/trials/competitive'), repeat: planned('docs/trials/competitive/repeat') })
update('docs/tasks.md', {
  agent: markdown(['Browser','Agent'], keys.map((key,i) => [labels[i], share(key, 'agent')])),
  render: markdown(['Browser','PNG','Searchable PDF'], keys.flatMap((key,i) => key === 'lightpanda' ? [] : [[labels[i], share(key, 'png'), share(key, 'pdf')]])),
  tasks: markdown(['Task', ...ours], jobs)
})
update('README.md', { cost, tasks: markdown(['Task', ...ours], jobs), browser: markdown(['Measurement', ...ours], browser) })
const bill = ['Browser','Verified','No cache','With cache']
const bills = ['<thead><tr><th>' + bill.join('</th><th>') + '</th></tr></thead>', '<tbody>', ...unseen.map(([name,done,,,fresh,cached], i) => '  <tr' + (i ? '' : ' class="ours"') + '><td>' + [name,done,fresh,cached].join('</td><td>') + '</td></tr>'), '</tbody>'].join('\n')
update('docs/index.html', { cost: bills, tasks: html(jobs), browser: html(browser) })
