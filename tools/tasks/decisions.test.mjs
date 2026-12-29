import assert from 'node:assert/strict'
import test from 'node:test'
import { completion, parse, plan, totals, compare } from './decisions.mjs'

test('only a listed mark and a single action are accepted', () => {
  assert.equal(parse('CLICK e2', ['e1']), undefined)
  assert.equal(parse('TYPE e1', ['e1']), undefined)
  assert.equal(parse('CLICK e1\nCLICK e2', ['e1', 'e2']), undefined)
  assert.equal(parse('RUN alert(1)', ['e1']), undefined)
  assert.equal(parse('MORE', [], false), undefined)
  assert.deepEqual(parse('MORE', [], true), { do: 'read' })
  assert.equal(parse('TYPE e1 Hà Nội', ['e1']).text, 'Hà Nội')
})

test('one response, including reasoning and cached tokens', () => {
  const text = JSON.stringify({ type: 'text', part: { text: 'CLICK e3' } })
  const step = JSON.stringify({ type: 'step_finish', part: { tokens: {
    input: 20, output: 3, reasoning: 7, cache: { read: 5, write: 1 } }, cost: 0 } })
  const out = completion(text + '\n' + step)
  assert.deepEqual([out.answer, out.input, out.output, out.read], ['CLICK e3', 26, 10, 5])
  assert.throws(() => completion([step, step].join('\n')))
  assert.throws(() => completion(step + '\n{"type":"tool_use"}'))
})

test('failed attempts are charged and no success has no price', () => {
  const row = { ok: false, calls: 1, retries: 0, more: 0, input: 100, output: 20, ms: 60, cpu: 0.1,
    trace: [{ read: 40, write: 0, cost: 0 }] }
  const prices = { input: 1, cache: 0.5, output: 2, cpu: 0 }
  assert.equal(totals([row], prices).scenarioUsdPerSuccess, null)
  const result = totals([row, { ...row, ok: true }], prices)
  assert.equal(result.cliCostPerSuccess, 0)
  assert.equal(result.scenarioUsdPerSuccess, 240 / 1e6)
  assert.equal(result.tokensPerSuccess, 240)
})

test('a plan can name a future link from the goal but cannot guess new marks', () => {
  const parsePlan = text => plan(text, ['e1', 'e2'], false, 'Find order AB-420 and follow Track parcel.')
  assert.deepEqual(parsePlan('TYPE e1 AB-420\nCLICK e2\nCLICK_LABEL Track parcel'), {
    do: 'steps', steps: [{ target: 'e1', text: 'AB-420' }, { target: 'e2' }, { label: 'Track parcel' }],
  })
  for (const bad of ['CLICK_LABEL Delete', 'CLICK e3', 'CLICK e1\nRUN script', 'CLICK e1\n'.repeat(8) + 'CLICK e2']) {
    assert.equal(parsePlan(bad), undefined)
  }
})

test('the 30% comparison needs complete live pairs, cold savings and retained success', () => {
  const prices = { input: 1, cache: 0.1, output: 2, cpu: 0 }
  const old = { mode: 'native', goal: 'first', page: 'order', input: 100, output: 0, cpu: 0,
    calls: 1, ok: true, trace: [{ read: 0, write: 0 }] }
  const fast = { ...old, mode: 'adaptive', input: 50 }
  const run = (row, goals = ['first']) => compare([old, row], goals, prices)
  assert.ok(run(fast).passed)
  assert.equal(run({ ...fast, input: 100, trace: [{ read: 90, write: 0 }] }).passed, false)
  assert.equal(run({ ...fast, replay: true }).complete, false)
  assert.equal(run(fast, ['first', 'second']).complete, false)
  assert.deepEqual(run({ ...fast, ok: false }).lost, ['order'])
})
