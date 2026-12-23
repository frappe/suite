import { chromium } from '@playwright/test'
import { readFileSync } from 'node:fs'
const base = process.env.BASE_URL
const browser = await chromium.launch({ executablePath: process.env.E2E_CHROME_PATH })
const login = await browser.newContext({ baseURL: base })
await login.request.post('/api/method/login', { form: { usr: 'Administrator', pwd: 'admin' } })
const state = await login.storageState()
for (const path of ['/drive', '/drive']) {
  const ctx = await browser.newContext({ baseURL: base, storageState: state, viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  await browser.startTracing(page, { path: '/tmp/trace.json', categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'v8', 'blink', 'disabled-by-default-v8.compile', 'toplevel', 'loading'] })
  await page.goto(path)
  await page.waitForLoadState('networkidle')
  await page.waitForTimeout(500)
  await browser.stopTracing()
  const { traceEvents } = JSON.parse(readFileSync('/tmp/trace.json', 'utf8'))
  const names = {}
  for (const e of traceEvents) if (e.ph === 'M' && e.name === 'thread_name') names[`${e.pid}:${e.tid}`] = e.args.name
  const byThread = {}
  for (const e of traceEvents) if (e.ph === 'X') (byThread[`${e.pid}:${e.tid}`] ??= []).push(e)
  const total = []
  for (const [k, list] of Object.entries(byThread)) {
    list.sort((a, b) => a.ts - b.ts || (b.dur ?? 0) - (a.dur ?? 0))
    const stack = []; const self = {}; let sum = 0
    for (const e of list) {
      while (stack.length && stack.at(-1).ts + (stack.at(-1).dur ?? 0) <= e.ts) stack.pop()
      const d = e.tdur ?? e.dur ?? 0
      self[e.name] = (self[e.name] ?? 0) + d
      if (stack.length) self[stack.at(-1).name] -= d
      else sum += d
      stack.push(e)
    }
    total.push([sum / 1000, names[k] ?? k, Object.entries(self).sort((a, b) => b[1] - a[1]).slice(0, 22).map(([n, v]) => `${n}=${(v / 1000).toFixed(0)}`).join(' ')])
  }
  total.sort((a, b) => b[0] - a[0])
  for (const [ms, n, s] of total.slice(0, 7)) console.log('TRACE', n, ms.toFixed(0) + 'ms', s)
  console.log('NODES', await page.evaluate(() => { const c = {}; const walk = (r) => { for (const n of r.querySelectorAll('*')) { c[n.tagName] = (c[n.tagName] ?? 0) + 1; if (n.shadowRoot) walk(n.shadowRoot) } }; walk(document); return JSON.stringify(Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 12)) + ' styles ' + document.styleSheets.length + ' rules ' + [...document.styleSheets].reduce((a, s) => { try { return a + s.cssRules.length } catch { return a } }, 0) }))
  await ctx.close()
}
await browser.close()
