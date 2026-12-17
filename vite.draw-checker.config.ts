import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { defineConfig, type UserConfig } from 'vite'

const frontend = path.resolve(__dirname, 'frontend')
const requireFromRoot = createRequire(path.resolve(__dirname, 'package.json'))
const yjsVersion = requireFromRoot('yjs/package.json').version
const converterVersion = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, 'suite/draw/content/converter-version.json'), 'utf8'),
).version

function drawBuild(name: 'checker' | 'converter'): UserConfig {
  return {
    root: frontend,
    define: {
      __CHECKER_YJS__: JSON.stringify(yjsVersion),
      __CONVERTER_VERSION__: JSON.stringify(converterVersion),
    },
    publicDir: false,
    configFile: false,
    resolve: {
      alias: [{ find: '@', replacement: path.resolve(frontend, 'src') }],
      dedupe: ['yjs'],
    },
    ssr: { noExternal: true, target: 'node' },
    build: {
      ssr: path.resolve(frontend, `src/apps/draw/collab/${name}-entry.ts`),
      outDir: '../suite/draw/content/dist',
      emptyOutDir: false,
      minify: false,
      sourcemap: false,
      rollupOptions: { output: { format: 'cjs', entryFileNames: `${name}.cjs` } },
    },
  }
}

export default defineConfig(({ mode }) => drawBuild(mode === 'converter' ? 'converter' : 'checker'))
