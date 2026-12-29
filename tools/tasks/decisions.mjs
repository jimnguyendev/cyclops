// Only these verbs and currently displayed references can cross the model boundary.
export function parse(answer, refs, clipped) {
  if (answer === 'MORE' && clipped) return { do: 'read' }
  const match = /^(CLICK|TYPE) \{?(e?\d+)\}?(?: (.+))?$/.exec(answer)
  if (!match || (match[1] === 'TYPE') !== !!match[3]) return
  const target = 'e' + match[2].replace(/^e/, '')
  if (!refs.includes(target)) return
  return { do: match[1].toLowerCase(), target, text: match[3] }
}

export function totals(rows, prices, batch) {
  const sum = key => rows.reduce((n, row) => n + row[key], 0)
  const steps = rows.flatMap(row => row.trace)
  const batches = Array.isArray(batch) ? batch : batch ? [batch] : []
  const requests = batches.filter(b => b.usage)
  if (batches.some(b => !b.usage && b.pages?.length !== 0)) throw Error('Missing shared usage')
  steps.push(...requests.map(b => b.usage))
  const shared = key => requests.reduce((n, b) => n + b.usage[key], 0)
  const input = sum('input') + shared('input')
  const output = sum('output') + shared('output')
  const read = steps.reduce((n, step) => n + step.read, 0)
  const write = steps.reduce((n, step) => n + step.write, 0)
  const ok = rows.filter(row => row.ok).length
  const per = n => ok ? n / ok : null
  // Within a batch, elapsed times overlap. Older recordings only stored job times.
  const elapsed = batches.length ? batches.reduce((n,b) => n + b.ms, 0) : sum('ms')
  return {
    ok, attempts: rows.length, calls: sum('calls') + requests.length, retries: sum('retries'), more: sum('more'),
    input, output, tokensPerSuccess: per(input + output),
    read, write,
    cliCostPerSuccess: steps.every(t => Number.isFinite(t.cost)) ? per(steps.reduce((n, step) => n + step.cost, 0)) : null,
    scenarioUsdPerSuccess: per(((input - read) * prices.input + read * prices.cache +
      output * prices.output) / 1e6 + sum('cpu') * prices.cpu),
    msPerSuccess: Number.isFinite(elapsed) ? per(elapsed) : null,
  }
}

// OpenCode reports cache reads/writes and reasoning separately from fresh tokens.
export function completion(stdout) {
  const events = stdout.trim().split('\n').map(line => JSON.parse(line))
  const steps = events.filter(e => e.type === 'step_finish')
  if (steps.length !== 1 || events.some(e => e.type === 'error' || e.type === 'tool_use')) {
    throw Error('Expected one OpenCode response without tools')
  }
  const { tokens, cost, reason } = steps[0].part
  const { input, output, cache, reasoning = 0 } = tokens
  const read = cache?.read ?? 0, write = cache?.write ?? 0
  if (![input, output, reasoning, read, write].every(n => Number.isSafeInteger(n) && n >= 0)) throw Error('Missing token counts')
  const answer = events.filter(e => e.type === 'text').map(e => e.part.text).join('').trim()
  return { input: input + read + write, output: output + reasoning, read, write, reasoning, cost, answer, finish: reason }
}

// A planner may refer to a future control by exact name only if the user
// named it in the goal. Never send model-supplied JavaScript or selectors.
export function plan(answer, refs, clipped, goal) {
  if (clipped && answer === 'MORE') return { do: 'read' }
  const lines = answer.split(/\r?\n/)
  if (lines.length > 8) return
  const steps = []
  for (const line of lines) {
    const label = /^CLICK_LABEL (.+)$/.exec(line)?.[1]
    if (label && label.trim() && goal.includes(label)) {
      steps.push({ label })
      continue
    }
    const action = parse(line, refs, false)
    if (!action) return
    steps.push(action.do === 'type' ? { target: action.target, text: action.text } : { target: action.target })
  }
  return { do: 'steps', steps }
}

// A call cap or missing pair must never turn a partial run into a win.
// Charge every attempt, including failures. Also price the same run cold.
export function compare(rows, expected, prices, baseline = 'native', candidate = 'adaptive') {
  const group = mode => rows.filter(row => row.mode === mode)
  const before = group(baseline), after = group(candidate)
  const complete = subset => subset.length === expected.length && subset.every((r, i) =>
    !r.replay && r.goal === expected[i] && r.calls > 0 && r.trace.length === r.calls)
  if (!expected.length || !complete(before) || !complete(after)) return { complete: false, passed: false }
  const cost = rates => {
    const oldCost = totals(before, rates).scenarioUsdPerSuccess
    const newCost = totals(after, rates).scenarioUsdPerSuccess
    return { oldCost, newCost, reduction: oldCost > 0 && newCost !== null ? 1 - newCost / oldCost : null }
  }
  const observedCache = cost(prices), cold = cost({ ...prices, cache: prices.input })
  const lost = before.filter((r, i) => r.ok && !after[i].ok).map(r => r.page)
  const passed = !lost.length && observedCache.reduction >= 0.30 && cold.reduction >= 0.30
  return { complete: true, pairs: expected.length, baseline, candidate, lost, observedCache, cold, passed }
}
