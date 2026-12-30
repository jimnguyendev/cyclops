// node tools/bench-retrieval.mjs train-v1.1.json /path/to/cyclops > runs.jsonl
// See docs/trials/retrieval/protocol.md. Only IDs, ranks and byte counts leave the harness.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { promisify } from 'node:util'
import { hash, sample, squash } from './tasks/passages.mjs'

const run = promisify(execFile)
const [, , data, binary = './cyclops'] = process.argv
const byHash = key => (a, b) => hash(a[key]).localeCompare(hash(b[key]))
const bytes = value => Buffer.byteLength(JSON.stringify(value))
const budgets = [5500, 13500]

function select(file) {
  const excluded = new Set(sample(file).map(d => d.title)) // also checks dataset digest
  const docs = JSON.parse(readFileSync(file)).data.slice(20).filter(({ title, paragraphs }) => {
    const size = Buffer.byteLength(paragraphs.map(p => p.context).join('\n'))
    return !excluded.has(title) && size >= 30000 && size <= 64000
  }).sort(byHash('title')).slice(0, 100)
  assert.equal(new Set(docs.map(d => d.title)).size, 100)
  return docs
}

function terms(text) {
  const counts = new Map()
  for (const word of text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [])
    counts.set(word, (counts.get(word) ?? 0) + 1)
  return counts
}

function cosine(lines, question) {
  const docs = lines.map(terms), df = new Map()
  for (const doc of docs)
    for (const word of doc.keys()) df.set(word, (df.get(word) ?? 0) + 1)
  function vector(counts) {
    const weights = new Map()
    for (const [word, count] of counts) {
      const idf = 1 + Math.log((1 + docs.length) / (1 + (df.get(word) ?? 0)))
      weights.set(word, (1 + Math.log(count)) * idf)
    }
    const norm = Math.hypot(...weights.values()) || 1
    for (const [word, value] of weights) weights.set(word, value / norm)
    return weights
  }
  const query = vector(terms(question))
  return docs.map((doc, index) => {
    const v = vector(doc)
    let score = 0
    for (const [word, weight] of query) score += weight * (v.get(word) ?? 0)
    return { line: index + 1, score }
  }).sort((a, b) => b.score - a.score || a.line - b.line)
}

function pack(lines, ranked, budget) {
  const passages = []
  let left = budget - 40
  for (const { line } of ranked) {
    const row = { line, text: lines[line - 1] }, size = bytes(row) + 1
    if (size > left) {
      if (!passages.length) throw Error('First passage exceeds budget')
      return { passages, next: passages.length }
    }
    passages.push(row)
    left -= size
  }
  return { passages, next: null }
}

async function observe(lines, budget, read) {
  let size = 0
  try {
    const result = await read()
    size = bytes(result)
    assert.ok(size <= budget, 'Oversized response')
    const ranks = result.passages.map(({ line, text }) => {
      assert.ok(Number.isInteger(line) && line >= 1 && line <= lines.length && lines[line - 1] === text,
        'Source mismatch at line ' + line)
      return line
    })
    assert.equal(new Set(ranks).size, ranks.length)
    return { bytes: size, ranks }
  } catch (e) {
    return { bytes: size, ranks: [], error: (e.stderr || e.message).trim().slice(0, 160) }
  }
}

const docs = select(data)
console.error((await run(binary, ['--version'])).stdout.trim())
let html
const server = createServer((req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  res.end(html)
}).listen(0, '127.0.0.1')
await once(server, 'listening')
const rows = []
try {
  for (const { paragraphs } of docs) {
    const q = paragraphs.flatMap(p => p.qas).sort(byHash('id'))[0]
    const gold = paragraphs.findIndex(p => p.qas.includes(q)) + 1
    const lines = paragraphs.map(p => squash(p.context))
    const ranked = cosine(lines, q.question)
    html = '<!doctype html><meta charset=utf-8><main>' + lines.map(s =>
      '<p>' + s.replaceAll('&', '&amp;').replaceAll('<', '&lt;') + '</p>').join('') + '</main>'
    const url = 'http://127.0.0.1:' + server.address().port + '/' + q.id
    for (const budget of budgets) {
      const cyclops = await observe(lines, budget, async () => {
        const args = ['fetch', url, '--query', q.question, '--max-bytes', String(budget)]
        return JSON.parse((await run(binary, args, { timeout: 15000 })).stdout)
      })
      const tfidf = await observe(lines, budget, () => pack(lines, ranked, budget))
      const row = { id: q.id, gold, budget, cyclops, tfidf }
      rows.push(row)
      console.log(JSON.stringify(row))
    }
  }
} finally {
  server.close()
}

for (const budget of budgets) {
  const group = rows.filter(row => row.budget === budget)
  for (const method of ['cyclops', 'tfidf']) {
    const other = method === 'cyclops' ? 'tfidf' : 'cyclops'
    const hits = group.filter(row => row[method].ranks.includes(row.gold))
    const errors = group.filter(row => row[method].error).length
    console.error({ budget, method, hits: hits.length, errors,
      first: hits.filter(row => row[method].ranks[0] === row.gold).length,
      unique: hits.filter(row => !row[other].ranks.includes(row.gold)).length,
      meanBytes: group.reduce((n, row) => n + row[method].bytes, 0) / group.length })
    if (errors) process.exitCode = 1
  }
}
