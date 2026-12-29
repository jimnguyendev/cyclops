// Same inputs for every browser. No public websites, accounts or external writes.
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'

const html = body => '<!doctype html><meta charset="utf-8"><title>Workspace</title><body>' + body
const items = Array.from({ length: 180 }, (_, i) => ({
  id: 'PO-' + (4000 + i), name: ['Lamps', 'Desks', 'Shelves'][i % 3], price: 35 + (i * 113 % 400),
}))
const catalog = html(`<h1>Stock room</h1><button>Show desks</button><main></main>
<script>
let items = ${JSON.stringify(items)};
function show(list) {
  document.querySelector('main').innerHTML = list.map(x =>
    '<p>' + x.name + ' $' + x.price + ' <button>Reserve ' + x.id + '</button></p>').join('')
}
show(items)
document.querySelector('button').onclick = () => show(items.filter(x => x.name === 'Desks'))
document.querySelector('main').onclick = e => {
  if (e.target.tagName === 'BUTTON') document.body.innerHTML = '<h1>Reserved ' + e.target.textContent.slice(8) + '</h1>'
}
</script>`)

const order = html(`<h1>Find shipment</h1><input aria-label="Order number"><button>Search</button><main></main>
<script>
document.querySelector('button').onclick = async () => {
  const value = document.querySelector('input').value
  const order = await (await fetch('/orders/' + encodeURIComponent(value))).json()
  document.querySelector('main').innerHTML = order ? '<a href="/track/' + order.id + '">Track parcel</a>' : 'No shipment'
}
</script>`)

const cart = html(`<div id="shop"></div><script src="/react.js"></script><script src="/react-dom.js"></script>
<script>
const h = React.createElement
function Cart() {
  const [qty, update] = React.useState(0), [paid, confirm] = React.useState(false)
  return paid ? h('h1', null, 'Receipt for ' + qty + ' seats at $' + qty * 35)
    : h('main', null, h('h1', null, 'Team plan'), h('p', null, qty + ' seats selected'),
        h('button', { onClick: () => update(qty + 1) }, 'Add seat'),
        h('button', { disabled: !qty, onClick: () => confirm(true) }, 'Confirm'))
}
ReactDOM.createRoot(document.getElementById('shop')).render(h(Cart))
</script>`)

const editor = html(`<link rel="stylesheet" href="/quill.css"><h1>Meeting notes</h1>
<div id="note"></div><button>Save note</button><output></output>
<script src="/quill.js"></script><script>
const editor = new Quill('#note')
document.querySelector('button').onclick = () => {
  localStorage.setItem('note', editor.getText().trim())
  location.href = '/saved'
}
</script>`)

const inbox = html(`<h1>Support queue</h1><button>Unresolved</button><main></main>
<script>
const tickets = Array.from({length: 120}, (_,i) => ({id: 900+i, open: i%3 === 1, urgent: i===82}))
function draw(list) {
  document.querySelector('main').innerHTML = list.map(t => '<div>' +
    (t.urgent ? 'Urgent' : 'Normal') + ' <button>Open ticket ' + t.id + '</button></div>').join('')
}
draw(tickets)
document.querySelector('button').onclick = () => draw(tickets.filter(t => t.open))
document.querySelector('main').onclick = e => {
  if (e.target.tagName !== 'BUTTON') return
  const ticket = e.target.textContent.split(' ').pop()
  document.querySelector('main').innerHTML = '<h2>Ticket ' + ticket + '</h2><button>Resolve</button>'
  document.querySelector('main button').onclick = async e => {
    e.stopPropagation()
    const answer = await fetch('/resolve/' + ticket, {method:'POST'})
    document.querySelector('main').textContent = await answer.text()
  }
}
</script>`)

// Two sheets in print, one visible in the 900 × 570 viewport.
const report = html(`<style>
@page{size:900px 570px;margin:0}
*{box-sizing:border-box}body{margin:0;font:20px Arial;color:#112947}
section{width:900px;height:570px;padding:48px;background:#e4ecf6}
section+section{break-before:page;background:#fcf3e4}
img{float:right;width:315px;height:300px;background:#111}
h1{font-size:50px}p{border-top:2px solid;padding:20px 0;width:405px}
</style>
<section><img src="/cover.png"><h1>Field guide</h1><p>Edition 27</p><p>Volume one</p></section>
<section><h1>Index</h1><p>Chapter 12</p><p>Appendix B</p></section>`)

const ticket = html(`<style>
@page{size:900px 570px;margin:0}
*{box-sizing:border-box}body{margin:0;color:#142d34;font:22px Arial;background:#f7f5eb}
main{width:900px;padding:52px}
header{background:#153d42;color:white;padding:25px}
h1{font-size:64px;letter-spacing:-2px}p{font-size:32px;border-top:2px solid;padding-top:28px}
footer{margin-top:55px;font:bold 20px monospace;color:#294d50}
</style><main><header>Dispatch desk / Collection slip</header>
<h1>Parcel K73</h1><p>Pickup at West Dock on Friday</p><footer>Order AB-420</footer></main>`)

export const documents = {
  weekly: [['Weekly revenue', '38,920', '695', '8,150']],
  invoice: [['Studio Orbit', '0042', '2,450', 'Illustration']],
  boarding: [['Northline Air', 'SGN', 'HND', '06F']],
  report: [['Field guide', 'Edition 27'], ['Chapter 12', 'Appendix B']],
}
export const cheapest = items.filter(x => x.name === 'Desks').sort((a, b) => a.price - b.price)[0].id

export function serve(folder, agents, { proofOnly = false } = {}) {
  const files = new Map()
  const add = (url, body, type = 'text/html') => files.set('/' + url, [type, body])
  const docs = file => fs.readFileSync(new URL('../../docs/' + file, import.meta.url))
  if (!proofOnly) for (const name of Object.keys(documents)) add(name, name === 'report' ? report : docs('demo/' + name + '.html'))
  if (!proofOnly) add('cover.png', docs('still.png'), 'image/png')
  // The proof and context demos have no third-party dependencies.
  add('catalog', catalog)
  add('inbox', inbox)
  add('proof', order.replace('/track/', '/proof-track/'))
  for (const [number, id] of [['AB-420', 'K73'], ['AB-421', 'K74']]) {
    add('proof-track/' + id, ticket.replace('K73', id).replace('AB-420', number))
    add('orders/' + number, JSON.stringify({ id }), 'application/json')
  }
  if (agents) {
    const vendor = (name, file, type = 'application/javascript') => add(name, fs.readFileSync(path.join(folder, 'node_modules', file)), type)
    vendor('react.js', 'react/umd/react.production.min.js')
    vendor('react-dom.js', 'react-dom/umd/react-dom.production.min.js')
    vendor('quill.js', 'quill/dist/quill.js')
    vendor('quill.css', 'quill/dist/quill.core.css', 'text/css')
    for (const [name, page] of Object.entries({ order, cart, editor })) add(name, page)
    for (let i = 0; i < 100; i++) {
      const id = 'K' + (73 + i)
      add('orders/AB-' + (420 + i), JSON.stringify({ id }), 'application/json')
      add('track/' + id, html('<h1>Parcel ' + id + '</h1><p>Pickup at West Dock on Friday</p>'))
    }
    add('saved', html('<h1>Saved</h1><p></p><script>document.querySelector("p").textContent=localStorage.getItem("note")</script>'))
  }
  return http.createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    if (req.url === '/resolve/982' && req.method === 'POST') return res.end('Ticket 982 resolved')
    const file = files.get(req.url)
    if (!file) { res.writeHead(404); return res.end('Missing') }
    res.setHeader('Content-Type', file[0] + (file[0].startsWith('image') ? '' : '; charset=utf-8'))
    res.end(file[1])
  })
}
