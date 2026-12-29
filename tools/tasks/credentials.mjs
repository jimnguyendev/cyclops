import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const run = promisify(execFile)
// Resolve only the selected Go integration. Never pass keys through argv, logs or files.
export async function activeGoKey() {
  if (process.env.OPENCODE_GO_API_KEY) return process.env.OPENCODE_GO_API_KEY
  try {
    const {stdout} = await run('opencode', ['auth','export','opencode-go'], {timeout:5000})
    const active = JSON.parse(stdout).filter(c => c.active && c.integrationID === 'opencode-go' && c.value.type === 'key')
    if (active.length === 1 && active[0].value.key) return active[0].value.key
  } catch {}
  throw Error('Set OPENCODE_GO_API_KEY or select an active OpenCode Go API account')
}
