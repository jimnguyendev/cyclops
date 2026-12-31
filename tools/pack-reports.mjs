// Build a standalone Node SDK folder. The caller archives or tests it locally.
import {mkdirSync, copyFileSync, writeFileSync} from 'node:fs'
import {dirname, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
if (!process.argv[2]) throw Error('Supply a new output directory')
const dest=resolve(process.argv[2])
const root=fileURLToPath(new URL('../',import.meta.url))
mkdirSync(dirname(dest),{recursive:true})
mkdirSync(dest)
for (const file of ['LICENSE','docs/integrations.md','docs/roadmap.md','tools/print-vector.mjs',
  'tools/compat.mjs','tools/tasks/dashboard.mjs','packaging/browser.mjs','packaging/webdriver.mjs',
  'packaging/session.mjs','packaging/binding.mjs','packaging/dashboard.mjs','packaging/planner.mjs','packaging/go.mjs']) {
  const output=join(dest,file)
  mkdirSync(dirname(output),{recursive:true})
  copyFileSync(join(root,file),output)
}
writeFileSync(join(dest,'package.json'),JSON.stringify({
  name:'cyclops-chromium-reports',private:true,type:'module',engines:{node:'>=22'},
  exports:'./packaging/session.mjs',dependencies:{'playwright-core':'1.66.1'}
},null,2)+'\n')
writeFileSync(join(dest,'README.md'),`# Cyclops reports for Chromium

This kit uses a separate Chrome installation. It contains the JS adapter only.
Use Node 22 or newer. On Windows the CLI looks for Chrome under Program Files.
Set CHROME to the executable path on other platforms or for a custom install.

Run these commands from the extracted directory.

    npm install --ignore-scripts
    node tools/compat.mjs
    node tools/print-vector.mjs "https://school.example/report/7" "#revision" "RUN-0007" report.pdf

Replace the sample URL, selector and version with those of your trusted application.
Use a fresh output filename. The app must set window.ready to the specified version
after the charts finish rendering. See docs/integrations.md for the SDK.
Do not put passwords or session credentials in command arguments.
`)
console.log(dest)
