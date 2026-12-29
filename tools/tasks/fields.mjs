import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

export const cases = JSON.parse(readFileSync(new URL('../../docs/trials/fields/cases.json',import.meta.url)))
export const modes = ['moli','semantic','fields']
export const order = i => modes.map((_,j)=>modes[(j+i)%modes.length])
export const model = 'deepseek-v4.1-flash'
export const prices = {input:0.15,cache:0.003,output:0.60,cpu:0.04/3600}

const digest = s => createHash('sha256').update(s).digest('hex')
export function fixture({site,fields}) {
  const expected = fields.map(({type},i)=>{
    const token = digest(site+'/'+i).slice(0,8)
    if (type==='email') return token+'@example.org'
    if (type==='url') return 'https://example.org/'+token
    if (type==='tel') return '20255501'+String(parseInt(token,16)%100).padStart(2,'0')
    return 'Test '+token
  })
  const shuffled = fields.map(({key},i)=>[key,expected[i]]).sort(([a],[b])=>digest(a).localeCompare(digest(b)))
  const record = Object.fromEntries(shuffled)
  if (shuffled.length !== Object.keys(record).length) throw Error('Duplicate translated keys')
  const goal = 'Fill these fields without submitting. '+JSON.stringify(record)
  const escape = s => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;')
  const html = '<!doctype html><meta charset=utf-8><form>'+fields.map(({label,type},i)=>
    '<div><label for="f'+i+'">'+escape(label)+'</label><input id="f'+i+'" aria-label="'+escape(label)+'" type="'+type+'"></div>'
  ).join('')+'</form>'
  return {expected,record,goal,html}
}
export function verdict(actual, expected) {
  if (!Array.isArray(actual) || actual.length !== expected.length) return 'unverified'
  if (actual.every((v,i)=>v===expected[i])) return 'ok'
  if (actual.some((v,i)=>v && v!==expected[i])) return 'wrong'
  return actual.some(Boolean) ? 'partial' : 'empty'
}
