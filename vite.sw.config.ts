import fs from 'node:fs'
import path from 'node:path'
import { defineConfig } from 'vite'

const guardServedOutput = () => ({
  name: 'slides-sw-output-guard',
  writeBundle(options, bundle) {
    const forbidden = ['{{', '{%', '{#', 'process.env']
    for (const fileName of Object.keys(bundle)) {
      const code = fs.readFileSync(path.join(options.dir!, fileName), 'utf-8')
      const found = forbidden.filter((token) => code.includes(token))
      if (found.length) {
        throw new Error(`${fileName} must not contain ${found.join(', ')}`)
      }
    }
  },
})

export default defineConfig({
  root: import.meta.dirname,
  publicDir: false,
  define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [guardServedOutput()],
  build: {
    outDir: 'suite/www',
    emptyOutDir: false,
    minify: false,
    sourcemap: false,
    target: 'es2020',
    lib: {
      entry: path.resolve(import.meta.dirname, 'frontend/src/apps/slides/service-worker.js'),
      formats: ['iife'],
      name: 'slidesServiceWorker',
      fileName: () => 'service-worker.js',
    },
  },
})
