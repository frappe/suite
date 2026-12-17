import { spawn } from 'node:child_process'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd: appRoot, stdio: 'inherit' })
    child.on('error', reject)
    child.on('exit', (code, signal) => {
      if (code === 0) resolve()
      else reject(new Error(`${cmd} ${args.join(' ')} exited with ${signal ?? code}`))
    })
  })
}

await run(process.execPath, ['scripts/copy-noise-suppression-assets.mjs'])

const smallBuilds = [
  ['exec', 'vite', 'build', '--config', 'vite.sw.config.ts'],
  ['exec', 'vite', 'build', '--config', 'vite.checker.config.ts'],
  ['exec', 'vite', 'build', '--config', 'vite.checker.config.ts', '--mode', 'converter'],
  ['exec', 'vite', 'build', '--config', 'vite.sheets-checker.config.ts'],
  ['exec', 'vite', 'build', '--config', 'vite.sheets-checker.config.ts', '--mode', 'converter'],
  ['exec', 'vite', 'build', '--config', 'vite.slides-checker.config.ts'],
  ['exec', 'vite', 'build', '--config', 'vite.slides-checker.config.ts', '--mode', 'converter'],
  ['exec', 'vite', 'build', '--config', 'vite.draw-checker.config.ts'],
  ['exec', 'vite', 'build', '--config', 'vite.draw-checker.config.ts', '--mode', 'converter'],
]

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
