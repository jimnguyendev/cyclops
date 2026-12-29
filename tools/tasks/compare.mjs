// Re-price an existing baseline and a candidate run. Never call a planner here.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { compare, totals } from './decisions.mjs'

const [baseline, candidate = baseline] = process.argv.slice(2)
if (!baseline) throw Error('Usage: node tools/tasks/compare.mjs BASELINE_DIR [CANDIDATE_DIR]')
function load(dir, mode) {
  const read = name => fs.readFileSync(path.join(dir, name), 'utf8')
  const meta = JSON.parse(read('meta.json'))
  const rows = read('attempts.jsonl').trim().split('\n').filter(Boolean).map(line => JSON.parse(line))
    .filter(r => r.mode === mode)
  assert.ok(rows.every(r => r.name === 'cyclops' && !r.replay), 'Only live Cyclops attempts can be compared')
  assert.deepEqual(rows.map(row => row.page), meta.cases, 'Missing attempts or inconsistent fixtures')
  return { meta, rows }
}
const before = load(baseline, 'native'), after = load(candidate, 'adaptive')
for (const key of ['provider', 'model', 'prices', 'cases']) {
  assert.deepEqual(before.meta[key], after.meta[key], 'Different ' + key)
}
const { prices, model } = before.meta
const report = compare([...before.rows, ...after.rows], before.rows.map(row => row.goal), prices)
console.log(JSON.stringify({
  model, prices, pairedInOneRun: path.resolve(baseline) === path.resolve(candidate),
  before: totals(before.rows, prices), after: totals(after.rows, prices), ...report,
}, null, 2))
if (!report.passed) process.exitCode = 1
