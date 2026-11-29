// End-to-end smoke test for ROD. Requires a build in dist/ (`pnpm build`).
// Serves dist/, boots in headless Chromium, walks title -> race -> pause -> results, checks a
// phone viewport with touch controls, fails on console errors and writes screenshots to ./shots/.
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'

const port = 4300 + Math.floor(Math.random() * 500)
const url = process.env.SMOKE_URL ?? `http://127.0.0.1:${port}/`
const out = process.env.SHOTS_DIR ?? 'shots'
mkdirSync(out, { recursive: true })
const server = process.env.SMOKE_URL ? null : spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(port), '--strictPort', '--host', '127.0.0.1'], { stdio: 'ignore' })
let browser
const guard = setTimeout(() => fail('timed out'), 480_000)
function cleanup() {
  clearTimeout(guard)
  try { server?.kill('SIGTERM') } catch {}
}
async function fail(msg) {
  console.error(`smoke: FAIL — ${msg}`)
  await browser?.close().catch(() => {})
  cleanup()
  process.exit(1)
}
async function waitForServer() {
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(url)).ok) return } catch {}
    await new Promise(r => setTimeout(r, 250))
  }
  throw new Error('preview server did not start')
}
async function open(context, errors) {
  // Software WebGL in CI is slow: start on low quality.
  await context.addInitScript(() => {
    if (!localStorage.getItem('rod.save')) localStorage.setItem('rod.save', JSON.stringify({ version: 2, quality: 'low' }))
  })
  const page = await context.newPage()
  page.on('console', m => m.type() === 'error' && !/GPU stall|WebGL/.test(m.text()) && errors.push(m.text()))
  page.on('pageerror', e => errors.push(String(e)))
  page.on('response', r => r.status() >= 400 && errors.push(`HTTP ${r.status()} ${r.url()}`))
  await page.goto(url)
  await page.waitForSelector('#ui[data-screen]', { timeout: 90_000 })
  await page.waitForFunction(() => !document.getElementById('boot'), null, { timeout: 30_000 })
  return page
}
const shot = (page, name) => page.screenshot({ path: `${out}/${name}.png`, timeout: 90_000 })

try {
  await waitForServer()
  const carManifest = await (await fetch(new URL('assets/cars/cars.json', url))).json()
  if (carManifest.carrasco?.url !== '/manus-storage/game/sha256/cc09434fc18c8274e066ac5f32eff62b64cb1773b8de4722d8a50ee2572cc944.glb') throw new Error('Carrasco stable asset URL missing from car manifest')
  if (carManifest.carrasco?.fallbackUrl !== 'assets/cars/carrasco.glb') throw new Error('Carrasco GitHub Pages fallback missing from car manifest')
  const fallback = await fetch(new URL(carManifest.carrasco.fallbackUrl, url))
  if (!fallback.ok || Number(fallback.headers.get('content-length') ?? 0) < 100_000) throw new Error('Carrasco GLB fallback is missing or empty')
  await fallback.body?.cancel()
  browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
  const errors = []
  // ── desktop ──
  const desk = await browser.newContext({ viewport: { width: 1280, height: 720 } })
  const page = await open(desk, errors)
  if ((await page.getAttribute('#ui', 'data-screen')) === 'story') {
    await shot(page, '01-story')
    await page.click('[data-act="intro-ok"]')
  }
  await page.waitForSelector('.s-title .logo')
  await page.waitForTimeout(1500)
  await shot(page, '02-title')
  await page.click('[data-act="free"]')
  await page.waitForSelector('.s-free')
  await page.click('[data-act="race-free"]')
  await page.waitForSelector('#ui[data-screen="race"]')
  await page.waitForTimeout(1500)
  await shot(page, '03-countdown')
  await page.keyboard.down('KeyW')
  await page.waitForTimeout(5000)
  await shot(page, '04-race')
  await page.keyboard.up('KeyW')
  await page.keyboard.press('Escape')
  await page.waitForSelector('.s-pause')
  await shot(page, '05-pause')
  // finish instantly through the debug hook to check the results flow
  await page.evaluate(() => {
    const app = window.rod
    app.act('resume')
    const r = app.race
    r.sim.final = r.sim.standings()
    app.finishRace()
  })
  await page.waitForSelector('.s-results')
  await shot(page, '06-results')
  await page.click('[data-act="results-ok"]')
  await page.click('[data-act="garage"]')
  await page.waitForSelector('.s-garage')
  await page.waitForTimeout(800)
  await shot(page, '07-garage')
  // ── phone ──
  const phone = await browser.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
  const m = await open(phone, errors)
  if ((await m.getAttribute('#ui', 'data-screen')) === 'story') await m.tap('[data-act="intro-ok"]')
  await m.tap('[data-act="champ"]')
  await m.waitForSelector('.s-champ')
  await m.tap('[data-act="champ-new"]')
  await m.waitForSelector('[data-act="race-champ"]')
  await shot(m, '08-mobile-champ')
  await m.tap('[data-act="race-champ"]')
  await m.waitForSelector('.touch:not(.hidden) .tbtn.steer')
  await m.waitForTimeout(6000)
  await shot(m, '09-mobile-race')
  if (errors.length) await fail(errors.slice(0, 8).join('\n'))
  console.log('smoke: OK')
  cleanup()
  await Promise.race([browser.close(), new Promise(resolve => setTimeout(resolve, 3000))])
  process.exit(0)
} catch (e) {
  await fail(e?.stack ?? String(e))
}
