// Portable CLI for a trusted, revisioned application on Windows, macOS or Linux.
import {open} from 'node:fs/promises'
import {join} from 'node:path'
import {printVectorReport} from '../packaging/session.mjs'

const [url,ready,version,output,...extra] = process.argv.slice(2)
if (!url || !ready || !version || !output?.toLowerCase().endsWith('.pdf') || extra.length) {
  console.error('Usage: node tools/print-vector.mjs URL SELECTOR VERSION OUTPUT.pdf')
  process.exitCode=2
} else {
  const {chromium} = await import('playwright-core')
  const executablePath = process.env.CHROME || (process.platform === 'win32' && process.env.ProgramFiles
    ? join(process.env.ProgramFiles,'Google','Chrome','Application','chrome.exe') : undefined)
  const {pdf,protocol} = await printVectorReport(chromium,{url,ready,version,executablePath,http3:true})
  const file=await open(output,'wx',0o600)
  try { await file.writeFile(pdf) } finally { await file.close() }
  console.log('Chromium',protocol,pdf.length,'bytes')
}
