import process from 'node:process'

import { contentBuilds, run, runAll } from './build-content.mjs'

await run(process.execPath, ['scripts/copy-noise-suppression-assets.mjs'])

const smallBuilds = [['exec', 'vite', 'build', '--config', 'vite.sw.config.ts'], ...contentBuilds]

await Promise.all([run('pnpm', ['exec', 'vite', 'build']), runAll(smallBuilds, 2)])
