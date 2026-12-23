import { chromium } from '@playwright/test'
import { readFileSync, readdirSync } from 'node:fs'
const base = process.env.BASE_URL
const exe = process.env.E2E_CHROME_PATH
function cpu() {
  const by = {}
  for (const p of readdirSync('/proc').filter((x) => /^\d+$/.test(x))) {
    try {
      const cmd = readFileSync(`/proc/${p}/cmdline`, 'utf8')
      if (!/headless|chrome/.test(cmd)) continue
      const type = cmd.match(/--type=([\w-]+)/)?.[1] ?? 'browser'
      const f = readFileSync(`/proc/${p}/stat`, 'utf8').split(') ')[1].split(' ')
      by[type] = (by[type] ?? 0) + (Number(f[11]) + Number(f[12])) / 100
    } catch {}
  }
  return by
}
const variants = {
  base: [],
  noopt: ['--js-flags=--no-opt --no-maglev'],
  nogpu: ['--disable-gpu', '--disable-gpu-compositing'],
  smallwindow: ['--force-device-scale-factor=0.25'],
  misc: ['--disable-site-isolation-trials', '--disable-features=IsolateOrigins,site-per-process,Translate,OptimizationHints,MediaRouter', '--js-flags=--no-opt --no-maglev', '--disable-background-networking'],
  single: ['--js-flags=--single-threaded'],
}
for (const [name, args] of Object.entries(variants)) {
  const browser = await chromium.launch({ executablePath: exe, args })
  const login = await browser.newContext({ baseURL: base })
  await login.request.post('/api/method/login', { form: { usr: 'Administrator', pwd: 'admin' } })
  const state = await login.storageState()
  await login.close()
  for (const path of ['/drive', '/suite']) {
    const before = cpu(); const sums = {}; let wall = 0; let bytes = 0; let reqs = 0
    const n = 6
    const type = {}
    for (let i = 0; i < n; i++) {
      const ctx = await browser.newContext({ baseURL: base, storageState: state, viewport: { width: 1440, height: 900 } })
      const page = await ctx.newPage()
      const cdp = await ctx.newCDPSession(page)
      await cdp.send('Performance.enable')
      page.on('response', async (r) => { reqs++; const t = r.request().resourceType(); type[t] = (type[t] ?? 0) + 1 })
      const t = performance.now()
      await page.goto(path)
      await page.waitForLoadState('networkidle')
      wall += performance.now() - t
      const { metrics } = await cdp.send('Performance.getMetrics')
      for (const m of metrics) sums[m.name] = (sums[m.name] ?? 0) + m.value
      bytes += await page.evaluate(() => performance.getEntriesByType('resource').reduce((a, r) => a + r.decodedBodySize, 0))
      if (i === 0 && name === 'base') console.log(path, await page.evaluate(() => performance.getEntriesByType('resource').sort((a, b) => b.decodedBodySize - a.decodedBodySize).slice(0, 12).map((r) => `${r.name.split('/').pop()} ${Math.round(r.decodedBodySize / 1000)}k ${Math.round(r.duration)}ms`).join('\n')))
      await ctx.close()
    }
    const after = cpu()
    const d = Object.fromEntries(Object.entries(after).map(([k, v]) => [k, +((v - (before[k] ?? 0)) / n).toFixed(2)]))
    const pick = ['TaskDuration', 'ScriptDuration', 'V8CompileDuration', 'LayoutDuration', 'RecalcStyleDuration', 'Nodes', 'JSHeapUsedSize']
    console.log(name, path, 'wall', Math.round(wall / n), 'reqs', reqs / n, JSON.stringify(Object.fromEntries(Object.entries(type).map(([k,v])=>[k,v/n]))), 'MB', (bytes / n / 1e6).toFixed(1), 'cpu/proc(live)', JSON.stringify(d), JSON.stringify(Object.fromEntries(pick.map((k) => [k, +(sums[k] / n).toFixed(3)]))))
  }
  await browser.close()
}
