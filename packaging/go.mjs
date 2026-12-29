// One conversation per planner. Only the explicit prompt goes to OpenCode Go.
import { randomUUID } from 'node:crypto'

export function goPlanner({ key, model = 'deepseek-v4.1-flash', session = randomUUID() }) {
  if (typeof key !== 'string' || !key.trim()) throw Error('Missing OpenCode Go key')
  return async prompt => {
    const response = await fetch('https://opencode.ai/inference/go/openai/v1/chat/completions', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key, 'x-opencode-session': session },
      body: JSON.stringify({ model, temperature: 0, max_tokens: 512, thinking: {type:'disabled'},
        messages: [{role:'user',content:prompt}] }),
    })
    if (!response.ok) throw Error('OpenCode Go HTTP ' + response.status)
    return goUsage(await response.json(), model)
  }
}

export function goUsage({model, choices, usage}, expected) {
  if (model !== expected || choices?.length !== 1 || !usage) throw Error('Unexpected Go response')
  const {message, finish_reason: finish} = choices[0]
  const {prompt_tokens:input, completion_tokens:output, total_tokens:total, opencode:go} = usage
  const read = usage.prompt_tokens_details?.cached_tokens ?? go?.tokens?.cache_read ?? 0
  const write = (go?.tokens?.cache_write_5m ?? 0) + (go?.tokens?.cache_write_1h ?? 0)
  const reasoning = usage.completion_tokens_details?.reasoning_tokens ?? go?.tokens?.reasoning ?? 0
  if (![input,output,read,write,reasoning].every(n => Number.isSafeInteger(n) && n >= 0) ||
      input + output !== total || read + write > input || reasoning > output)
    throw Error('Inconsistent Go token counts')
  // Chat Completions already includes reasoning and cache reads in its totals.
  const answer = finish === 'stop' && !message?.tool_calls && typeof message?.content === 'string'
    ? message.content.trim() : ''
  return { input, output, read, write, reasoning, cost:usage.cost, listCost:go?.list_cost,
    allowance:go?.allowance, billing:go?.billing_source, answer, finish }
}
