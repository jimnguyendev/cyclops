import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

export const hash = value => createHash('sha256').update(value).digest('hex')
export const model = 'deepseek-v4.1-flash'
export const budget = 13500
export const binaries = {
  moli:'062110eb37bc0e6efd65306077c104a774269b31e414183e2939f3511fb8f357',
  cyclops:'e59856b2f14bf316a889e526496a780b4e750e758153958747c13ad0e7c36a22'
}
export const order = i => i%2 ? ['cyclops','moli'] : ['moli','cyclops']
const byHash = key => (a,b) => hash(key(a)).localeCompare(hash(key(b)))
export const squash = s => s.replace(/\s+/g,' ').trim()
export function sample(file, dev = false) {
  const bytes = readFileSync(file)
  assert.equal(hash(bytes),'3527663986b8295af4f7fcdff1ba1ff3f72d07d61a20f487cb238a6ef92fd955')
  const all = JSON.parse(bytes).data
  const docs = dev ? all.slice(0,1) : all.slice(20)
    .filter(d=>{
      const size = Buffer.byteLength(d.paragraphs.map(p=>p.context).join('\n'))
      return size>=40000 && size<=64000
    }).sort(byHash(d=>d.title)).slice(0,10)
  assert.equal(new Set(docs.map(d=>d.title)).size, dev ? 1 : 10)
  return docs.map(({title,paragraphs})=>{
    const {id,question,answers} = paragraphs.flatMap(p=>p.qas).sort(byHash(q=>q.id))[0]
    const lines = paragraphs.map(p=>squash(p.context))
    const html = '<!doctype html><meta charset=utf-8><main>'+lines.map(s=>
      '<p>'+s.replaceAll('&','&amp;').replaceAll('<','&lt;')+'</p>').join('')+'</main>'
    return {id,title,question,lines,html,gold:answers.map(a=>squash(a.text)),
      line:1+paragraphs.findIndex(p=>p.qas.some(q=>q.id===id))}
  })
}

// SQuAD-style normalization, plus an exact substring in the actual observation.
const normalize = s => squash(s.toLowerCase().replace(/[!-/:-@[-\x60{-~]/g,'').replace(/\b(a|an|the)\b/g,' '))
export function verified(answer, shown, gold) {
  return !!answer && answer!=='NONE' && shown.some(line=>line.includes(answer)) &&
    gold.some(g=>normalize(g)===normalize(answer))
}
