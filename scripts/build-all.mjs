import process from 'node:process'

import { contentBuilds, run } from './build-content.mjs'

await run(process.execPath, ['scripts/copy-noise-suppression-assets.mjs'])

const smallBuilds = [['exec', 'vite', 'build', '--config', 'vite.sw.config.ts'], ...contentBuilds]

const mainBuild = run('pnpm', ['exec', 'vite', 'build'])
const auxiliaryBuilds = (async () => {
  const queue = [...smallBuilds]
  const workers = Array.from({ length: 2 }, async () => {
    while (queue.length) {
      await run('pnpm', queue.shift())
    }
  })
  await Promise.all(workers)
})()

await Promise.all([mainBuild, auxiliaryBuilds])
