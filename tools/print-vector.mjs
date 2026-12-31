// Native report CLI. Set CYCLOPS_BIN or put cyclops on PATH.
import {open} from 'node:fs/promises'
import {printVectorReport} from '../packaging/session.mjs'

const [url,ready,version,output,...extra] = process.argv.slice(2)
if (!url || !ready || !version || !output?.toLowerCase().endsWith('.pdf') || extra.length) {
  console.error('Usage: node tools/print-vector.mjs URL SELECTOR VERSION OUTPUT.pdf')
  process.exitCode=2
} else {
  const {pdf,protocol}=await printVectorReport({url,ready,version})
  const file=await open(output,'wx',0o600)
  try { await file.writeFile(pdf) } finally { await file.close() }
  console.log('Cyclops',protocol,pdf.length,'bytes')
}
