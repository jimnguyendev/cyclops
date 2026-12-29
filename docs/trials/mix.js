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
  const [original, revised, settings] = await Promise.all([records('initial'), records('revised'), load('revised/meta.json')])
  const { prices, cases } = JSON.parse(settings)
  const baseline = original.filter(row => row.mode === 'native')
  const initial = original.filter(row => row.mode === 'adaptive')
  for (const group of [initial, baseline, revised]) {
    if (group.length !== cases.length || group.some((r,i) => r.page !== cases[i])) throw Error('Inconsistent inputs')
  }
  function render() {
    const weights = cases.map(name => Number(form.elements[name].value))
    const total = weights.reduce((a,b) => a+b,0)
    for (const name of cases) form.querySelector('[data-count=' + name + ']').textContent = form.elements[name].value
    const cacheRate = form.elements.cold.checked ? prices.input : prices.cache
    function score(rows) {
      let amount = 0, ok = 0
      rows.forEach((row,i) => {
        const cached = row.trace.reduce((sum, step) => sum + step.read, 0)
        const tokens = (row.input - cached) * prices.input + cached * cacheRate + row.output * prices.output
        amount += weights[i] * (tokens / 1e6 + row.cpu * prices.cpu)
        if (row.ok) ok += weights[i]
      })
      return { ok, unit: ok ? amount / ok : null }
    }
    const old = score(baseline), plan = score(form.elements.first.checked ? initial : revised)
    const change = old.unit && plan.unit ? (1 - plan.unit / old.unit) * 100 : null
    const money = v => v === null ? '—' : '$' + v.toFixed(6)
    form.querySelector('[data-cost]').textContent = money(old.unit) + ' → ' + money(plan.unit)
    form.querySelector('[data-pass]').textContent = old.ok + '/' + total + ' → ' + plan.ok + '/' + total + ' verified'
    const verdict = change === null ? '' : Math.abs(change).toFixed(1) + '% ' + (change < 0 ? 'higher' : 'lower')
    result.textContent = !total ? 'Choose at least one job' : !plan.ok ? 'No verified completion' :
      verdict + (plan.ok < old.ok ? ' · lost completions' : change >= 30 ? ' · hit 30%' : ' · below target')
  }
  form.oninput = render
  form.onreset = () => requestAnimationFrame(render)
  render()
  form.hidden = false
}
start().catch(() => { form.hidden = true })
