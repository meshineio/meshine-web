import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

if (!process.env.CHROMIUM_BIN) throw new Error('Set CHROMIUM_BIN to the Chromium executable')
const vite = await createServer({ server: { host: '127.0.0.1', port: 0, open: false } })
let browser
try {
  await vite.listen()
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN })
  const page = await browser.newPage()
  page.setDefaultTimeout(10000)
  page.on('pageerror', error => console.error(error))
  await page.route('**/src/stores/capabilities.ts*', route => route.fulfill({
    contentType: 'text/javascript',
    body: 'export const useCapabilitiesStore = () => window.capabilities',
  }))
  await page.route('**/src/stores/sessionCache.ts*', route => route.fulfill({
    contentType: 'text/javascript',
    body: 'export const useSessionCacheStore = () => ({ acquire: async () => window.session })',
  }))
  await page.route('**/src/utils/encryptedCall.ts*', route => route.fulfill({
    contentType: 'text/javascript',
    body: 'export const encryptedCall = (...args) => window.read(...args)',
  }))
  // Leave the first WASM request pending to exercise the loading timeout.
  let downloads = 0
  await page.route('**/meshine_runtime_bg.wasm', route => {
    if (++downloads > 1) return route.continue()
  })
  await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}/tests/empty.html`)
  await page.evaluate(() => import('/tests/runtime.ts'))
  await page.getByText('Could not load Resource Monitor.').waitFor({ timeout: 15000 })
  await page.getByText('Retry').click()
  await page.getByText('Processes: 7').waitFor()
  assert.equal(downloads, 2)
  await page.getByText('Clicks: 0').click()
  await page.getByText('Clicks: 1').waitFor()
  await page.evaluate(() => { window.registered = false })
  await page.getByText('Resource Monitor unavailable').waitFor()
  assert.equal(await page.evaluate(() => window.reads), 1)
  await page.evaluate(() => { window.registered = true })
  await page.getByText('Processes: 7').waitFor()
  await page.evaluate(() => { window.capabilities.byRealm.test[1].enabled = false })
  await page.getByText('Resource Monitor unavailable').waitFor()
  const reads = await page.evaluate(() => window.reads)
  await page.waitForTimeout(2200)
  assert.equal(await page.evaluate(() => window.reads), reads)
  await page.reload()
  await page.evaluate(() => import('/tests/runtimeProperties.ts'))
  await page.getByText('Allow once').waitFor()
  assert.equal(await page.evaluate(() => window.reads), 0)
  await page.getByText('Allow once').click()
  const control = page.getByRole('slider')
  await page.waitForFunction(() => window.reads === 1)
  await page.waitForTimeout(500)
  assert.equal(await control.count(), 0, 'a malformed reply is not a reading')
  await control.waitFor()
  assert.equal(await control.inputValue(), '35')
  await control.press('ArrowRight')
  await page.waitForFunction(() => window.writes === 1)
  await page.evaluate(() => { window.registered = false })
  await control.press('ArrowRight')
  await page.getByText('Connection lost or access denied.').waitFor()
  assert.equal(await page.evaluate(() => window.writes), 1)
  assert.equal(await control.count(), 0)
  await page.evaluate(() => { window.registered = true })
  await page.getByText('Retry').click()
  await page.getByText('Allow once').click()
  await control.waitFor()
  assert.equal(await control.inputValue(), '36')
  await page.evaluate(() => { window.capabilities.byRealm.test[1].enabled = false })
  await page.getByText('Connection lost or access denied.').waitFor()
  assert.equal(await control.count(), 0)
  await page.evaluate(() => { window.capabilities.byRealm.test[1].enabled = true })
  await page.getByText('Retry').click()
  await page.getByText('Allow once').click()
  await control.waitFor()
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.getByText('Loading…').waitFor()
  const hiddenReads = await page.evaluate(() => window.reads)
  await page.waitForTimeout(2200)
  assert.equal(await page.evaluate(() => window.reads), hiddenReads)
  await page.evaluate(() => {
    delete document.hidden
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.getByText('Allow once').waitFor()
} finally {
  await browser?.close()
  await vite.close()
}
