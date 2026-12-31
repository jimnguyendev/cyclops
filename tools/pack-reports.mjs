// Build a standalone Node SDK folder. The caller archives or tests it locally.
import {mkdirSync, copyFileSync, writeFileSync} from 'node:fs'
import {dirname, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
if (!process.argv[2]) throw Error('Supply a new output directory')
const dest=resolve(process.argv[2])
const root=fileURLToPath(new URL('../',import.meta.url))
mkdirSync(dirname(dest),{recursive:true})
mkdirSync(dest)
for (const file of ['LICENSE','LICENSES-BLOOD-BROWSER','LICENSES-NATIVE','LICENSES-V8','docs/integrations.md','docs/roadmap.md','native/h3/README.md','tools/print-vector.mjs',
  'tools/compat.mjs','tools/native-media.mjs','tools/session.mjs','tools/tasks/dashboard.mjs','packaging/transport.mjs', 'packaging/browser.mjs','packaging/webdriver.mjs',
  'packaging/session.mjs','packaging/binding.mjs','packaging/dashboard.mjs','packaging/planner.mjs','packaging/go.mjs']) {
  const output=join(dest,file)
  mkdirSync(dirname(output),{recursive:true})
  copyFileSync(join(root,file),output)
}
writeFileSync(join(dest,'package.json'),JSON.stringify({
  name:'cyclops-native-reports',private:true,type:'module',engines:{node:'>=22'},
  exports:'./packaging/session.mjs'
},null,2)+'\n')
const bin=process.env.CYCLOPS_BIN || join(root,'cyclops')
copyFileSync(bin,join(dest,'cyclops'))
writeFileSync(join(dest,'README.md'),`# Cyclops native reports

Use Node 22+ and the included Cyclops executable on the same OS and CPU as
the build host. The SDK uses only Node standard modules. Run from this folder.

    export CYCLOPS_BIN="$PWD/cyclops"
    node tools/compat.mjs
    node tools/native-media.mjs
    node tools/print-vector.mjs "https://school.example/report/7" "#revision" "RUN-0007" report.pdf

Use the trusted application URL, ready selector and version. Set window.ready
to the requested version after all charts settle. Choose a new output file.
See docs/integrations.md for the site pool and optional report transports.
The HTTP/3 reader is built separately. The standard kit can run without it.
Never put credentials in arguments.
`)
console.log(dest)
