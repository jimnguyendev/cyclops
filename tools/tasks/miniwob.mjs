export const revision = '9817e4c9618092f2db8962e13690ed718d3f4db8'
export const cases = [
  'click-link','enter-text','click-button-sequence','click-checkboxes',
  'find-greatest','click-tab','click-option','enter-text-dynamic',
  'click-dialog','search-engine','order-food','phone-book',
]
export const model = 'deepseek-v4.1-flash'
export const cap = 3
export const seed = 'cyclops-first-encounter-1'
export const browsers = ['moli','cyclops']
export const order = i => i%2 ? [...browsers].reverse() : browsers
export const rates = {input:0.15,cache:0.003,output:0.60,cpu:0.04/3600}
