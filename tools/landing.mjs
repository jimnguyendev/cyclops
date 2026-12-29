// node tools/landing.mjs http://127.0.0.1:8000/ [playwright-core directory] [headless shell]
// Start a static server in docs/ first. Test the same bytes that GitHub Pages serves.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)(process.argv[3] || 'playwright-core')
const root = new URL(process.argv[2])
if (!['localhost','127.0.0.1','[::1]','jimnguyendev.github.io'].includes(root.hostname)) throw Error('Expected the local site or GitHub Pages')
const browser = await chromium.launch({ executablePath: process.argv[4], chromiumSandbox: true })
try {
  const page = await browser.newPage({ reducedMotion: 'reduce' })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  for (const width of [390,1366]) {
    await page.setViewportSize({ width, height: 844 })
    for (const name of ['index','fewer-calls']) {
      const url = new URL(name + '.html', root).href
      console.log(width, url)
      assert.ok((await page.goto(url)).ok())
      await page.evaluate(async () => { await document.fonts.ready })
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
      const movie = page.locator('video')
      assert.ok(await movie.isVisible())
      assert.equal(await movie.getAttribute('poster'), 'film/poster.png')
      assert.equal(await movie.locator('source').getAttribute('src'), 'film/cyclops.mp4')
      if (name === 'index') {
        assert.equal(await page.locator('.actions a').first().getAttribute('href'), '#cost')
        const mix = page.locator('#mix')
        await mix.waitFor({ timeout: 5000 })
        assert.equal(await mix.locator('[data-cost]').innerText(), '$0.003160 → $0.001455')
        assert.equal(await mix.locator('[data-calls]').innerText(), '9 → 4 model calls')
        assert.equal(await mix.locator('[data-pass]').innerText(), '3/3 → 3/3 verified')
        await mix.locator('[name=first]').check()
        assert.match(await mix.locator('[data-pass]').innerText(), /2\/3 verified/)
        assert.match(await mix.locator('[data-target]').innerText(), /lost completions/)
        await mix.locator('[name=first]').uncheck()
        for (const job of ['cart', 'editor']) await mix.locator('[name=' + job + ']').press('Home')
        assert.match(await mix.locator('output').innerText(), /0\.9% higher/)
        const tabs = page.locator('#speed [role=tab]')
        const exports = ['100.1 ms','Outside scope','No searchable text','139.4 ms','249.5 ms','636.6 ms']
        assert.equal(await tabs.count(), exports.length)
        for (const [i, value] of exports.entries()) {
          await tabs.nth(i).click()
          const row = page.locator('#race tbody tr').first()
          assert.equal(await row.locator('td:visible').last().innerText(), value)
          assert.equal(await row.locator('.bar').isVisible(), value.endsWith(' ms'))
          assert.ok(await page.locator('.comparison').evaluate(el => el.scrollWidth <= el.clientWidth))
        }
        await page.locator('#micro summary').click()
        assert.equal(await page.locator('#micro .ours').first().innerText(), '29.3 ms')
        await page.locator('[data-sample="invoice"]').click()
        await page.locator('#result').getByText(/Studio Orbit/).first().waitFor({ timeout: 4000 })
        await page.locator('[data-view="agent"]').click()
        assert.match(await page.locator('#markdown').innerText(), /model calls/)
        continue
      }
      const mix = page.locator('#mix')
      await mix.waitFor({ timeout: 5000 })
      const output = () => mix.locator('output').innerText()
      const zero = name => mix.locator('[name=' + name + ']').press('Home')
      const first = mix.locator('[name=first]')
      assert.match(await output(), /54\.0% lower/)
      await first.check()
      assert.match(await output(), /21\.8% lower.*lost/)
      await first.uncheck()
      await zero('editor')
      await zero('cart')
      assert.match(await output(), /0\.9% higher/)
      await zero('order')
      assert.match(await output(), /at least one/)
      await mix.locator('button').click()
      await page.waitForFunction(() => document.querySelector('#mix output').textContent.includes('54.0%'))
      await zero('order')
      await zero('editor')
      await first.check()
      assert.match(await output(), /No verified/)
    }
  }
  assert.deepEqual(errors, [])
  console.log('Landing page checks passed')
} finally { await browser.close() }
