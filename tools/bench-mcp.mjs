// What does an agent pay when it drives a browser through that browser's own MCP server?
//
//   node tools/bench-mcp.mjs --servers servers.json --editors DIR [--only cyclops,playwright] [--tasks order,books]
//     [--rounds 1] [--jobs 4] [--out DIR]
//
// Every server gets the same model, system prompt, task and limit of calls. Its tools and instructions
// reach the model exactly as it sends them. servers.json maps a name to { command, args }.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { activeGoKey } from './tasks/credentials.mjs'
import { cheapest, serve } from './tasks/pages.mjs'
import { option, tree } from './bench-runtime.mjs'

const MODEL = option('--model', 'deepseek-v4.1-flash'), MOST_CALLS = 20
const PRICES = { input: 0.15, cache: 0.003, output: 0.60, cpu: 0.04 / 3600 }
const SYSTEM = 'You are a web agent. Complete the task with the browser tools. When it is done, reply with the answer and nothing else.'
const out = path.resolve(option('--out', path.join(os.tmpdir(), 'cyclops-mcp-cost')))
const servers = JSON.parse(fs.readFileSync(option('--servers'), 'utf8'))
const only = option('--only')?.split(',') ?? Object.keys(servers)
const site = serve(path.resolve(option('--editors')), true)
await new Promise(d => site.listen(0, '127.0.0.1', d))
const at = 'http://127.0.0.1:' + site.address().port
/** What to do, and what the answer must contain. The first five pages are local, the others are on the web. */
const TASKS = {
  order: [`Open ${at}/order and track shipment AB-420. Which parcel is it, and where and when is the pickup?`, /K73\b(?=[^]*West Dock)(?=[^]*Friday)/i],
  catalog: [`Open ${at}/catalog, show the desks and reserve the desk with the lowest price. Which item number did you reserve?`, new RegExp(cheapest)],
  inbox: [`Open ${at}/inbox, show the unresolved tickets, open the urgent one and resolve it. What does the page say then?`, /982 resolved/i],
  cart: [`Open ${at}/cart, add seats until exactly 3 are selected and confirm. What does the receipt say?`, /3 seats[^]*\$?105/i],
  editor: [`Open ${at}/editor, write exactly "Release notes for Hà Nội" into the note and save it. What does the page say then?`, /Release notes for Hà Nội/],
  books: ['On https://books.toscrape.com/ open the category Travel. What does the book "Full Moon over Noah’s Ark" cost, and how many copies are available?', /49\.43(?=[^]*\b15\b)/],
  quotes: ['On https://quotes.toscrape.com/ find the page about the author Jane Austen. On which date was she born?', /December 16,? 1775|16 December 1775|1775-12-16/i],
  tables: ['On https://the-internet.herokuapp.com/tables, in the first table, what is the email address of the person whose due amount is $100.00?', /jdoe@hotmail\.com/],
  hockey: ['On https://www.scrapethissite.com/pages/forms/ search for the team "Boston Bruins". How many wins did they have in 1990?', /\b44\b/],
  python: ['According to https://docs.python.org/3/library/textwrap.html, what is the default value of the placeholder attribute of TextWrapper?', /\[\.\.\.\]/],
  todo: ['On https://todomvc.com/examples/react/dist/ add the todos "milk", "bread" and "eggs", then mark "bread" as completed. What does the counter at the bottom say?', /2 items? left/i],
}
// These were written after the last change to Cyclops, and nothing was changed for their sake.
const NEW = {
  login: ['On https://the-internet.herokuapp.com/login log in as tomsmith with the password SuperSecretPassword! What does the message at the top say?', /logged into a secure area/i],
  wait: ['On https://the-internet.herokuapp.com/dynamic_loading/2 press Start and wait. Which text appears?', /Hello World/i],
  elements: ['On https://the-internet.herokuapp.com/add_remove_elements/ add four elements, then delete one. How many Delete buttons are left?', /\b(3|three)\b/i],
  country: ['On https://www.scrapethissite.com/pages/simple/ what population is listed for Bhutan?', /699,?847/],
  films: ['On https://www.scrapethissite.com/pages/ajax-javascript/ choose the year 2012. Which film has the most nominations, and how many?', /Lincoln(?=[^]*\b12\b)/i],
  shop: ['On https://www.saucedemo.com/ log in as standard_user with the password secret_sauce, put the cheapest product into the cart and check out as Ann Lee with postal code 10115. What total does the overview show, tax included? Stop there.', /8\.63/],
  form: ['On https://www.selenium.dev/selenium/web/web-form.html write "hello" into the text input, choose "Two" in the dropdown (select) and submit. What does the page say then?', /Received/i],
  pizza: ['On https://httpbin.org/forms/post order a medium pizza with onion for Ann Lee, telephone 555-0100, and submit. Which values does the answer have for custname, size and topping?', /Ann Lee(?=[^]*medium)(?=[^]*onion)/i],
  quote: ['On https://quotes.toscrape.com/search.aspx find the quote by Albert Einstein with the tag "success". How does it go?', /become a man of success/i],
  tablet: ['On https://webscraper.io/test-sites/e-commerce/allinone open Computers, then Tablets. What does the Acer Iconia cost?', /96\.99/],
  people: ['On https://webscraper.io/test-sites/tables what is the username of Jacob in the first table?', /@fat\b/],
  wiki: ['On https://en.wikipedia.org/wiki/Cyclops_(play) who wrote the play, and which article does the section "See also" or the infobox name as its setting?', /Euripides/i],
}
const isNew = process.argv.includes('--new'); if (isNew) { for (const k of Object.keys(TASKS)) delete TASKS[k]; Object.assign(TASKS, NEW) }
const tasks = option('--tasks')?.split(',') ?? Object.keys(TASKS), rounds = Number(option('--rounds', 1)), jobs = Number(option('--jobs', 4))
const key = await activeGoKey()

/** Speaks to one MCP server over its standard input and output. */
async function connect({ command, args, env }) {
  const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'ignore'], detached: true, cwd: fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-')), env: { ...process.env, OPENCODE_GO_API_KEY: '', ...env } })
  const waits = new Map(); let rest = '', n = 0
  child.stdout.setEncoding('utf8').on('data', x => {
    rest += x
    for (let i; (i = rest.indexOf('\n')) >= 0; rest = rest.slice(i + 1)) try { const m = JSON.parse(rest.slice(0, i)); waits.get(m.id)?.(m); waits.delete(m.id) } catch {}
  })
  child.on('error', () => {}); child.stdin.on('error', () => {})
  const write = m => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n')
  const ask = (method, params) => new Promise((done, fail) => {
    const id = ++n, late = setTimeout(() => fail(Error('No answer to ' + method)), 90_000)
    waits.set(id, m => { clearTimeout(late); m.error ? fail(Error(m.error.message)) : done(m.result) }); write({ id, method, params })
  })
  const hello = await ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'bench', version: '1' } })
  write({ method: 'notifications/initialized' })
  const { tools } = await ask('tools/list', {})
  return { child, ask, tools, advice: hello.instructions ?? '', version: hello.serverInfo?.version, stop: () => { try { process.kill(-child.pid, 'SIGKILL') } catch {} } }
}

async function think(body, session) {
  for (let tries = 0; ; tries++) {
    const r = await fetch('https://opencode.ai/inference/go/openai/v1/chat/completions', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(90_000),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key, 'x-opencode-session': session }, body: JSON.stringify(body) }).catch(e => ({ ok: false, status: e.name, text: async () => '' }))
    if (r.ok) return r.json()
    const why = 'OpenCode Go: ' + r.status + ' ' + (await r.text()).slice(0, 200)
    if (tries === 4) throw Error(why)
    console.log('  again after', why)
    await new Promise(d => setTimeout(d, 2000 * 2 ** tries))
  }
}

async function attempt(name, task, round) {
  const [goal, want] = TASKS[task], began = Date.now(), row = { name, task, round, ok: false, calls: 0, input: 0, cached: 0, output: 0, cpu: 0, trace: [] }
  let mcp
  try {
    mcp = await connect(servers[name]); row.version = mcp.version
    const tools = mcp.tools.map(t => ({ type: 'function', function: { name: t.name, description: t.description ?? '', parameters: t.inputSchema } }))
    const messages = [{ role: 'system', content: SYSTEM + (mcp.advice ? '\n\n' + mcp.advice : '') }, { role: 'user', content: goal }]
    const session = crypto.randomUUID()
    while (row.calls < MOST_CALLS) {
      const { choices: [{ message }], usage } = await think({ model: MODEL, temperature: 0, max_tokens: 2048, thinking: { type: 'disabled' }, tools, messages }, session)
      const cached = usage.prompt_tokens_details?.cached_tokens ?? usage.opencode?.tokens?.cache_read ?? 0
      row.calls++; row.input += usage.prompt_tokens; row.cached += cached; row.output += usage.completion_tokens
      messages.push({ role: 'assistant', content: message.content ?? '', ...(message.tool_calls ? { tool_calls: message.tool_calls } : {}) })
      const step = { input: usage.prompt_tokens, cached, output: usage.completion_tokens, did: [] }; row.trace.push(step)
      if (!message.tool_calls?.length) { row.answer = message.content ?? ''; row.ok = want.test(row.answer); break }
      for (const call of message.tool_calls) {
        let text
        try {
          const r = await mcp.ask('tools/call', { name: call.function.name, arguments: JSON.parse(call.function.arguments || '{}') })
          text = r.content.map(c => c.type === 'text' ? c.text : `[${c.type}]`).join('\n')
        } catch (e) { text = 'Error: ' + e.message }
        step.did.push({ tool: call.function.name, arguments: call.function.arguments, bytes: Buffer.byteLength(text), said: text.slice(0, 1500) })
        messages.push({ role: 'tool', tool_call_id: call.id, content: text })
      }
    }
  } catch (e) { row.error = e.message }
  if (mcp) { try { row.cpu = (await tree(mcp.child.pid)).reduce((n, p) => n + p.cpu, 0) } catch {} mcp.stop() }
  row.ms = Date.now() - began
  return row
}

const cost = (r, cache) => ((r.input - r.cached) * PRICES.input + r.cached * cache + r.output * PRICES.output) / 1e6 + r.cpu * PRICES.cpu
fs.mkdirSync(out, { recursive: true })
const file = path.join(out, 'attempts.jsonl'), rows = [], queue = []
fs.writeFileSync(file, '')
// Neighbours in the queue differ in server, so a slow minute does not hit one of them alone.
for (let round = 0; round < rounds; round++) tasks.forEach((task, t) => only.forEach((_, i) => queue.push([only[(i + t + round) % only.length], task, round])))
await Promise.all(Array.from({ length: jobs }, async () => {
  for (let next; (next = queue.shift());) {
    const row = await attempt(...next); rows.push(row); fs.appendFileSync(file, JSON.stringify(row) + '\n')
    console.log(row.ok ? 'ok  ' : 'FAIL', row.name.padEnd(14), row.task.padEnd(8), String(row.calls).padStart(2), 'calls', String(row.input).padStart(7), 'in', String(row.output).padStart(5), 'out', row.ok ? '' : (row.error ?? row.answer ?? 'gave up').slice(0, 120).replace(/\s+/g, ' '))
  }
}))
console.table(only.map(name => {
  const all = rows.filter(r => r.name === name), ok = all.filter(r => r.ok).length, sum = f => all.reduce((n, r) => n + f(r), 0)
  return { name, ok: ok + '/' + all.length, calls: sum(r => r.calls), input: sum(r => r.input), cached: sum(r => r.cached), output: sum(r => r.output), cpu: +sum(r => r.cpu).toFixed(1),
    'fresh $/1k': +(1000 * sum(r => cost(r, PRICES.input)) / ok).toFixed(3), 'cached $/1k': +(1000 * sum(r => cost(r, PRICES.cache)) / ok).toFixed(3) }
}))
fs.writeFileSync(path.join(out, 'meta.json'), JSON.stringify({ date: new Date().toISOString(), model: MODEL, prices: PRICES, system: SYSTEM, mostCalls: MOST_CALLS, tasks: Object.fromEntries(tasks.map(t => [t, TASKS[t][0].replaceAll(at, 'http://127.0.0.1')])), versions: Object.fromEntries(only.map(n => [n, rows.find(r => r.name === n && r.version)?.version])) }, null, 2))
process.exit(0)
