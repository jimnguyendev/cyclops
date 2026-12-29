// Explicit adapter for trusted, single-field form jobs. Bindings are proposals,
// not permission to submit. Never infer consent from page content.
export async function bindForm(send, {url,field,button,value,follow}) {
  const start = new URL(url)
  if (!['https:','http:'].includes(start.protocol) || start.username || start.password ||
      typeof field !== 'string' || field.length > 200 || typeof button !== 'string' ||
      !button.trim() || button.length > 200 || typeof value !== 'string' || !value.trim() ||
      value.length > 1024 || /[\x00-\x1f\x7f]/.test(value) ||
      (follow !== undefined && (typeof follow !== 'string' || !follow.trim() || follow.length > 200)))
    throw Error('Invalid form request')
  const at = start.href
  const result = await send('Cyclops.act',{do:'read',as:'binding',at,field,button})
  const pair = result.page?.binding
  if (!pair || result.isLate || result.url !== at || !/^e[1-9]\d*$/.test(pair.field) ||
      !/^e[1-9]\d*$/.test(pair.button) || pair.field === pair.button) return null
  const steps = [{target:pair.field,text:value},{target:pair.button}]
  if (follow) steps.push({label:follow})
  return {do:'steps',at,binding:{field,button},steps}
}

// Only propose a positive, bounded change. A human or the caller's own policy
// must authorize the final click separately from deciding which controls match.
export async function bindCounter(send, {url, suffix, increment, submit, to}) {
  const start = new URL(url)
  if (!['https:','http:'].includes(start.protocol) || start.username || start.password ||
      !Number.isSafeInteger(to) || to < 1 || increment === submit ||
      ![suffix,increment,submit].every(s => typeof s === 'string' && s.trim() && s.length <= 160))
    throw Error('Invalid counter request')
  const at = start.href
  const spec = {suffix,increment,submit}
  const result = await send('Cyclops.act',{do:'read',as:'counter',at,counter:spec})
  const state = result.page?.counter
  if (!state || result.isLate || result.url !== at || !Number.isSafeInteger(state.count) ||
      state.count < 0 || state.count >= to || to - state.count > 7 ||
      !/^e[1-9]\d*$/.test(state.add) || !/^e[1-9]\d*$/.test(state.finish) || state.add === state.finish) return null
  const steps = Array.from({length:to - state.count}, () => ({target:state.add}))
  steps.push({target:state.finish})
  return {do:'steps',at,counter:{...spec,from:state.count,to},steps}
}
