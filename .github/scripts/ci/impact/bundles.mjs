import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { build, mergeConfig, loadConfigFromFile } from 'vite'

const [target, app, config, mode] = process.argv.slice(2)
const root = path.resolve(import.meta.dirname, '../../../..')
const outDir = mkdtempSync(path.join(tmpdir(), 'bundle-'))
const loaded = new Set()
const list = {
  name: 'ci-impact-modules',
  buildEnd() {
    for (const id of this.getModuleIds()) {
      const file = path.relative(root, id.replace(/[?#].*$/, ''))
      if (/^frontend\//.test(file) && !file.includes('node_modules')) loaded.add(file)
    }
  },
}
const env = { command: 'build', mode }
const { config: own } = await loadConfigFromFile(env, path.join(root, config), root)
await build(mergeConfig({ ...own, configFile: false, mode, logLevel: 'error' }, { plugins: [list], build: { outDir, emptyOutDir: true, minify: false } }))
rmSync(outDir, { recursive: true })
const bundle = `suite/${app}/content/dist/${mode === 'converter' ? 'converter' : 'checker'}.cjs`
writeFileSync(target, JSON.stringify({ [bundle]: [...loaded].sort() }))
