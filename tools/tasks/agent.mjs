// A deterministic agent. Decisions use only the text and numbered controls returned
// by observe(). There are no coordinates or application-specific selectors.
import { cheapest } from './pages.mjs'

export function observe(action, brief, fields) {
  const controls = [...document.querySelectorAll('input,button,a[href],[contenteditable="true"]')]
    .filter(el => !el.disabled && !el.hidden)
  if (action) {
    const el = controls[action.ref]
    if (action.type === 'focus') {
      el.focus()
      if (fields && el.select) el.select()
    }
    else el.click()
    return true
  }
  const view = {
    text: document.body.innerText.replace(/\s+/g, ' ').trim(),
    controls: controls.map(el => el.getAttribute('aria-label') || el.innerText.trim() || 'Editable'),
  }
  if (fields) view.fields = controls.map(el => el.tagName === 'INPUT' || el.getAttribute('contenteditable') === 'true')
  if (brief && (view.text.length > 280 || view.controls.length > 8)) {
    return { text: view.text.slice(0, 280), controls: view.controls.slice(0, 8), truncated: true, ...(fields ? { fields: view.fields.slice(0, 8) } : {}) }
  }
  return view
}

export const tasks = {
  async order({ read, type, click, index }) {
    await read('Find shipment')
    await type('Order number', 'AB-' + (420 + index))
    await click('Search')
    await read('Track parcel')
    await click('Track parcel')
    const result = await read('Pickup at West Dock on Friday')
    if (!result.includes('Parcel K' + (73 + index) + ' ')) throw Error('incorrect parcel')
  },
  async catalog({ read, click }) {
    await read('Stock room')
    await click('Show desks')
    const text = await read('Desks')
    const rows = [...text.matchAll(/Desks \$(\d+) Reserve (PO-\d+)/g)]
    if (rows.length !== 60 || text.includes('Lamps')) throw Error('incorrect filtered inventory')
    const best = rows.sort((a, b) => Number(a[1]) - Number(b[1]))[0][2]
    await click('Reserve ' + best)
    await read('Reserved ' + cheapest)
  },
  async inbox({ read, click }) {
    await read('Support queue')
    await click('Unresolved')
    const text = await read('Urgent')
    const id = /Urgent Open ticket (\d+)/.exec(text)?.[1]
    if (text.match(/Open ticket/g)?.length !== 40 || !id) throw Error('incorrect ticket list')
    await click('Open ticket ' + id)
    await read('Ticket ' + id)
    await click('Resolve')
    await read('Ticket 982 resolved')
  },
  async cart({ read, click }) {
    await read('0 seats selected')
    for (let n = 1; n <= 3; n++) {
      await click('Add seat')
      await read(n + ' seats selected')
    }
    await click('Confirm')
    await read('Receipt for 3 seats at $105')
  },
  async editor({ read, type, click }) {
    await read('Meeting notes')
    await type('Editable', 'Release notes for Hà Nội')
    await read('Release notes for Hà Nội')
    await click('Save note')
    await read('Saved Release notes for Hà Nội')
  },
}

export async function act(task, { evaluate, wait, send }, row, index = 0, brief = false) {
  let view
  const expression = '(' + observe + ')'
  const snapshot = async brief => {
    view = await evaluate(expression + (brief ? '(null,true)' : '()'))
    row.observations.push(JSON.stringify(view))
  }
  const read = async needle => {
    await wait('document.body && document.body.innerText.replace(/\\s+/g," ").includes(' + JSON.stringify(needle) + ')', needle)
    await snapshot(brief && !view)
    if (view.truncated && !view.text.includes(needle)) await snapshot(false)
    if (!view.text.includes(needle)) throw Error('observation missing ' + needle)
    return view.text
  }
  const action = async (type, label) => {
    if (view.truncated && !view.controls.includes(label)) await snapshot(false)
    const ref = view.controls.indexOf(label)
    if (ref < 0) throw Error('missing control ' + label)
    row.actions.push({ type, ref, label })
    await evaluate(expression + '(' + JSON.stringify({ type, ref }) + ')')
  }
  await tasks[task]({
    index, read, click: label => action('click', label),
    type: async (label, text) => {
      await action('focus', label)
      await send('Input.insertText', { text })
    },
  })
}
