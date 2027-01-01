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
} finally {
  await browser?.close()
  await vite.close()
}
