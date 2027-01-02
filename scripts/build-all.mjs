import process from 'node:process'

import { buildAllContent, run } from './build-content.mjs'

await run(process.execPath, ['scripts/copy-noise-suppression-assets.mjs'])

await Promise.all([
  run('pnpm', ['exec', 'vite', 'build']),
  run('pnpm', ['exec', 'vite', 'build', '--config', 'vite.sw.config.ts']),
  buildAllContent(),
])
