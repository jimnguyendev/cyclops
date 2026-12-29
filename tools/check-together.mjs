// Reprice the two paired runs offline. This checks the local engineering target only.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { totals } from './tasks/decisions.mjs'

const read = file => readFileSync(new URL('../docs/trials/' + file, import.meta.url), 'utf8')
const records = file => read(file + '.jsonl').trim().split('\n').map(line => JSON.parse(line))
const base = JSON.parse(read('competitive/meta.json'))
const separate = records('competitive/attempts')
const names = ['moli','cyclops']
const runs = ['first','reverse'].map((round, i) => {
  const dir = 'together/' + round + '/'
  const meta = JSON.parse(read(dir + 'meta.json'))
  for (const key of ['cpu','model','provider','prices','callCap','cases','modes']) assert.deepEqual(meta[key], base[key])
  assert.equal(meta.together, true)
  assert.equal(meta.provider, 'opencode-go')
  const plans = records(dir + 'plans')
  const rows = records(dir + 'attempts')
  assert.deepEqual(plans.map(p => p.name), i ? [...names].reverse() : names)
  assert.equal(rows.length, names.length * base.cases.length)
  for (const {name,pages,usage} of plans) {
    assert.equal(meta.versions[name], base.versions[name])
    assert.deepEqual(pages, base.cases)
    assert.ok(usage.input > 0 && usage.output > 0)
    const pick = all => all.filter(r => r.name === name)
    const jobs = pick(rows)
    assert.deepEqual(jobs.map(r => r.page), pages)
    assert.deepEqual(jobs.map(r => r.goal), pick(separate).map(r => r.goal))
    for (const r of jobs) {
      assert.ok(!r.replay && r.shared && typeof r.ok === 'boolean' && r.calls === r.trace.length && r.calls < meta.callCap)
      assert.equal(r.mode, name === 'cyclops' ? 'adaptive' : 'planned')
      for (const k of ['input','output']) assert.equal(r[k], r.trace.reduce((n,t) => n + t[k], 0))
    }
  }
  return {rows, plans}
})
function price(name, together) {
  const rows = (together ? runs.flatMap(r => r.rows) : separate).filter(r => r.name === name)
  const batches = together ? runs.flatMap(r => r.plans).filter(p => p.name === name) : []
  const { ok, attempts, calls, input, output, scenarioUsdPerSuccess: cached } = totals(rows, base.prices, batches)
  const fresh = totals(rows, {...base.prices, cache:base.prices.input}, batches).scenarioUsdPerSuccess
  return {name, together, ok, attempts, calls, input, output, fresh, cached}
}
const [moli, cyclops] = names.map(n => price(n, true))
console.table([...names.map(n => price(n, false)), moli, cyclops])
const passed = [moli,cyclops].every(r => r.ok === r.attempts) &&
  ['fresh','cached'].every(k => moli[k] > 0 && cyclops[k] > 0 && cyclops[k] <= 0.7 * moli[k])
console.log('Both browsers batching, 30% local target:', passed ? 'met' : 'not met')
if (!passed && process.argv.includes('--require-target')) process.exitCode = 1
