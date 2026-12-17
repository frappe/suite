import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { defineConfig, type UserConfig } from 'vite'

const frontend = path.resolve(__dirname, 'frontend')
const requireFromRoot = createRequire(path.resolve(__dirname, 'package.json'))
const yjsVersion = requireFromRoot('yjs/package.json').version
const converterVersion = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, 'suite/sheets/content/converter-version.json'), 'utf8'),
).version

const ironcalcWasm = fs
  .readFileSync(requireFromRoot.resolve('@ironcalc/wasm/wasm_bg.wasm'))
  .toString('base64')

const define = {
  __CHECKER_YJS__: JSON.stringify(yjsVersion),
  __CONVERTER_VERSION__: JSON.stringify(converterVersion),
  __IRONCALC_WASM__: JSON.stringify(ironcalcWasm),
}

const browserExcel = { find: /^exceljs$/, replacement: 'exceljs/dist/exceljs.min.js' }

function sheetsBuild(name: 'checker' | 'converter'): UserConfig {
  const entry = path.resolve(frontend, `src/apps/sheets/collab/${name}-entry.ts`)
  return {
    root: frontend,
    define,
    publicDir: false,
    configFile: false,
    resolve: {
      alias: [{ find: '@', replacement: path.resolve(frontend, 'src') }, browserExcel],
      dedupe: ['yjs'],
    },
    ssr: { noExternal: true, target: 'node' },
    build: {
      ssr: entry,
      outDir: '../suite/sheets/content/dist',
      emptyOutDir: false,
      minify: false,
      sourcemap: false,
      rollupOptions: {
        output: { format: 'cjs', entryFileNames: `${name}.cjs`, inlineDynamicImports: true },
      },
    },
  }
}

export default defineConfig(({ mode }) =>
  sheetsBuild(mode === 'converter' ? 'converter' : 'checker'),
)
