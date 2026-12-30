// Only the pinned public MiniWoB task pages and their own static assets.
// Keep downloaded sources outside the repository.
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { revision,cases } from './tasks/miniwob.mjs'
const root = process.argv[2]
if (!root) throw Error('Supply a scratch directory')
const base = 'https://raw.githubusercontent.com/Farama-Foundation/miniwob-plusplus/'+revision+'/miniwob/html/'
const queue = new Set(['click-button',...cases].map(name=>'miniwob/'+name+'.html'))
// Icons referenced via concatenation in the task's own JavaScript.
for (const icon of ['dairy','gluten-free','meat','peanuts','vegan'])
  queue.add('common/special/order-food/'+icon+'.png')
for (const file of queue) {
  const url=base+file
  const res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(20000)})
  if (res.status===404 && file==='miniwob/stripe.png') continue // absent upstream
  if (!res.ok) throw Error(file+' HTTP '+res.status)
  const data = Buffer.from(await res.arrayBuffer())
  await mkdir(join(root,dirname(file)),{recursive:true})
  await writeFile(join(root,file),data)
  if (file.endsWith('.html') || file.endsWith('.css')) {
    for (const match of data.toString().matchAll(/(?:src\s*=\s*|href\s*=\s*|url\(\s*)["']?([.\w/-]+\.(?:css|js|png|jpg|gif))\b/gi)) {
      const ref = new URL(match[1],url)
      if (ref.href.startsWith(base)) queue.add(ref.href.slice(base.length))
    }
  }
}
console.log('Fetched MiniWoB assets from',revision)
