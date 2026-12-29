// Reweight the published trials. No inference, account access or telemetry.
const form = document.getElementById('mix')
const result = form.querySelector('output')
async function load(path) {
  const response = await fetch('trials/' + path)
  if (!response.ok) throw Error('Could not load trial')
  return response.text()
}
async function start() {
  const records = async file => (await load(file + '/attempts.jsonl')).trim().split('\n').map(line => JSON.parse(line))
  const rival = form.elements.rival
  const dir = rival ? 'competitive' : 'revised'
  const [attempts, settings] = await Promise.all([records(dir), load(dir + '/meta.json')])
  const { prices, cases } = JSON.parse(settings)
  const groups = new Map()
  function add(name, rows) {
    if (rows.length !== cases.length || rows.some((r,i) => r.page !== cases[i] || r.replay || r.trace.length !== r.calls)) {
      throw Error('Inconsistent inputs')
    }
    groups.set(name, rows)
  }
  if (rival) {
    for (const name of ['cyclops', ...Array.from(rival.options, o => o.value)]) {
      add(name, attempts.filter(row => row.name === name))
    }
  } else {
    const original = await records('initial')
    add('native', original.filter(row => row.mode === 'native'))
    add('initial', original.filter(row => row.mode === 'adaptive'))
    add('revised', attempts)
  }
  function render() {
    const weights = cases.map(name => Number(form.elements[name].value))
    const total = weights.reduce((a,b) => a+b,0)
    for (const name of cases) form.querySelector('[data-count=' + name + ']').textContent = form.elements[name].value
    const cacheRate = form.elements.cold.checked ? prices.input : prices.cache
    function score(rows) {
      let amount = 0, ok = 0, calls = 0
      rows.forEach((row,i) => {
        const cached = row.trace.reduce((sum, step) => sum + step.read, 0)
        const tokens = (row.input - cached) * prices.input + cached * cacheRate + row.output * prices.output
        amount += weights[i] * (tokens / 1e6 + row.cpu * prices.cpu)
        calls += weights[i] * row.calls
        if (row.ok) ok += weights[i]
      })
      return { calls, ok, unit: ok ? amount / ok : null }
    }
    const baseline = groups.get(rival ? rival.value : 'native')
    const candidate = groups.get(rival ? 'cyclops' : form.elements.first.checked ? 'initial' : 'revised')
    const old = score(baseline), plan = score(candidate)
    const change = old.unit && plan.unit ? (1 - plan.unit / old.unit) * 100 : null
    const money = v => v === null ? '—' : '$' + v.toFixed(6)
    form.querySelector('[data-cost]').textContent = money(old.unit) + ' → ' + money(plan.unit)
    form.querySelector('[data-pass]').textContent = old.ok + '/' + total + ' → ' + plan.ok + '/' + total + ' verified'
    const verdict = change === null ? '' : Math.abs(change).toFixed(1) + '% ' + (change < 0 ? 'higher' : 'lower')
    if (rival) {
      const label = rival.selectedOptions[0].textContent
      form.querySelector('[data-pair]').textContent = label + ' → Cyclops'
      form.querySelector('[data-calls]').textContent = old.calls + ' → ' + plan.calls + ' model calls'
      const differs = baseline.some((r,i) => weights[i] && r.ok !== candidate[i].ok)
      form.querySelector('[data-target]').textContent = differs ? 'Different tasks passed. Failed attempts count toward cost.' : ''
      result.textContent = !total ? 'Choose at least one job' : !old.ok ? label + ' had no success' :
        !plan.ok ? 'Cyclops had no success' : verdict
    } else {
      result.textContent = !total ? 'Choose at least one job' : !plan.ok ? 'No verified completion' :
        verdict + (plan.ok < old.ok ? ' · lost completions' : change >= 30 ? ' · Met 30% in this mix' : ' · Below the 30% target')
    }
  }
  form.oninput = render
  form.onreset = () => requestAnimationFrame(render)
  render()
  form.hidden = false
}
start().catch(() => { form.hidden = true })
