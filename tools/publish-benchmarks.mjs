// Render the same static tables for GitHub, the no-JS site and its interactive comparison.
import assert from 'node:assert/strict'
import { totals } from './tasks/decisions.mjs'
import { readFileSync, writeFileSync } from 'node:fs'

const read = path => readFileSync(path, 'utf8')
const { meta, results: { cyclops } } = JSON.parse(read('docs/trials/browser.json'))
const version = JSON.parse(read('package.json')).version
assert.equal(cyclops.version, 'cyclops ' + version, 'Review release measurements before publishing')
const archive = read('docs/benchmarks.md').split('## Archived comparison')[1]
const tasks = read('docs/tasks.md').split('## Concurrent lookups')[1].split('## What drives')[0]
const names = ['Cyclops', 'Blood Browser', 'Lightpanda', 'obscura', 'moli', 'Chrome headless shell', 'Chrome']
function cells(source, name, index = 0) {
  const rows = source.split('\n').filter(line => line.startsWith('| ' + name + ' |'))
  assert.ok(rows[index], 'Missing benchmark row for ' + name)
  return rows[index].split('|').slice(2, -1).map(v => v.replaceAll('**', '').trim())
}
const columns = names.map(name => {
  const [ten, many, slip] = cells(tasks, name)
  const [ms, mb] = ten.split(' / '), [ms25, mb25] = many.split(' / ')
  return [slip, ms + ' ms', ms25 + ' ms', mb + ' MB', mb25 + ' MB']
})
const jobs = ['Lookup + PNG + PDF', '10 orders', '25 orders', 'RAM for 10 orders', 'RAM for 25 orders']
  .map((label,i) => [label, ...columns.map(values => values[i])])

const browser = [], latest = []
function add(label, source, samples, unit = 'ms', index = 0) {
  assert.ok(samples.every(Number.isFinite) && samples.length > 0, 'Missing data for ' + label)
  samples.sort((a,b) => a-b)
  const mid = Math.floor(samples.length/2)
  const median = (samples[mid] + samples[samples.length - 1 - mid]) / 2
  const format = v => v.toFixed(1) + ' ' + unit
  latest.push([label, format(median), samples.length > 1 ? format(samples[0]) : ''])
  const others = cells(archive, source, index).slice(1).map(value => value.split(' ')[0] + ' ' + unit)
  assert.equal(others.length, names.length - 1)
  browser.push([label, format(median), ...others])
}
const large = 'large page (5,000 elements, CSS)'
const runs = cyclops.runs
for (const [key,label,source] of [
  ['coldText', 'Start to text', 'cold start to text of the small page'],
  ['large', '5,000 elements', large],
  ['largeText', 'Large page text', 'text of the large page'],
  ['app', '2,000 rows', 'client-rendered app (2,000 rows)'],
  ['compute', 'JS computation', 'JavaScript compute loops'],
  ['serve', 'First CDP reply', '`serve` to first page evaluated over CDP']
]) {
  assert.ok(runs[key].length === meta.runs && runs[key].every(r => r.ok))
  add(label, source, runs[key].map(r => r.wallMs))
}
assert.equal(runs.memory.length, meta.treeRuns)
add('Peak RSS, large page', large, runs.large.map(r => r.rss / 1e6), 'MB', 2)
add('10 open pages', '10 pages, physical footprint', runs.memory.map(r => r.ten.footprint > 0 ? r.ten.footprint / 1e6 : NaN), 'MB')
add('Install size', 'whole install', [cyclops.sizes.install / 1e6], 'MB')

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
// The planner trial is independent of the scripted browser timings.
const trial = JSON.parse(read('docs/trials/competitive/meta.json'))
const records = read('docs/trials/competitive/attempts.jsonl').trim().split('\n').map(line => JSON.parse(line))
const keys = ['cyclops','bloodbrowser','lightpanda','obscura','moli','headlessshell','chrome']
assert.deepEqual(trial.cases, ['order','cart','editor'])
assert.equal(records.length, keys.length * trial.cases.length)
const usd = value => value === null ? 'N/A' : '$' + value.toFixed(6)
const costs = keys.map((key,i) => {
  const rows = records.filter(r => r.name === key)
  assert.deepEqual(rows.map(r => r.page), trial.cases)
  assert.ok(rows.every(r => !r.replay && r.calls > 0 && r.calls <= trial.callCap && r.calls === r.trace.length))
  assert.ok(rows.every(r => r.mode === (key === 'cyclops' ? 'adaptive' : 'planned')))
  const cached = totals(rows, trial.prices)
  const fresh = totals(rows, { ...trial.prices, cache: trial.prices.input })
  return [names[i] + ' ' + trial.versions[key].split(' ').at(-1), cached.ok + '/' + rows.length, cached.calls,
    usd(fresh.scenarioUsdPerSuccess), usd(cached.scenarioUsdPerSuccess)]
})
const cost = markdown(['Browser','Verified','Model calls','USD/success, all input fresh','USD/success, observed cache'], costs)
update('docs/agent-cost.md', { cost })
update('docs/benchmarks.md', { latest: markdown(['Measurement','Median','Minimum'],latest) })
update('README.md', {
  cost,
  tasks: markdown(['Task','Cyclops 0.12.0', ...names.slice(1)], jobs),
  browser: markdown(['Measurement', 'Cyclops ' + version, ...names.slice(1)], browser)
})
update('docs/index.html', { tasks: html(jobs), browser: html(browser) })
