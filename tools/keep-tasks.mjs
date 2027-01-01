// Packs the attempts of bench-tasks.mjs into the file that publish-benchmarks.mjs reads.
//   node tools/keep-tasks.mjs DIR    where DIR holds the folders full, proof, ten and twentyfive
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const suites = ['full', 'proof', 'ten', 'twentyfive'], rows = []
let meta
for (const suite of suites) {
  const run = JSON.parse(fs.readFileSync(path.join(process.argv[2], suite, 'results.json'), 'utf8'))
  const { date, platform, arch, cpu, node, rounds, versions, load } = run.meta
  meta ??= { platform, arch, cpu, node, rounds, versions, suites: {} }
  assert.deepEqual(versions, meta.versions, 'The suites ran different browsers')
  assert.equal(rounds, meta.rounds)
  meta.suites[suite] = { date, load }
  for (const { name, kind, page, round, ms, cpuMs, rssMB, footprintMB, bytes, error, ...row } of run.rows) {
    const passed = row.tabs ? row.completed === row.tabs.length : row.passed
    rows.push({ suite, name, kind, page, round, ms, cpuMs, rssMB, footprintMB, bytes, passed, error })
  }
}
const lines = rows.map(row => '  ' + JSON.stringify(row)).join(',\n')
fs.writeFileSync('docs/trials/tasks.json', '{"meta": ' + JSON.stringify(meta) + ',\n"rows": [\n' + lines + '\n]}\n')
