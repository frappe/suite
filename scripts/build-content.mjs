import { spawn } from 'node:child_process'
import { realpathSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export const contentBuilds = [
  'vite.checker.config.ts',
  'vite.sheets-checker.config.ts',
  'vite.slides-checker.config.ts',
  'vite.draw-checker.config.ts',
].flatMap((config) => [
  ['exec', 'vite', 'build', '--config', config],
  ['exec', 'vite', 'build', '--config', config, '--mode', 'converter'],
])

export function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd: appRoot, stdio: 'inherit' })
    child.on('error', reject)
    child.on('exit', (code, signal) => {
      if (code === 0) resolve()
      else reject(new Error(`${cmd} ${args.join(' ')} exited with ${signal ?? code}`))
    })
  })
}

export async function runAll(builds, atOnce) {
  const queue = [...builds]
  await Promise.all(
    Array.from({ length: atOnce }, async () => {
      while (queue.length) await run('pnpm', queue.shift())
    }),
  )
}

if (realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  try {
    await runAll(contentBuilds, 4)
  } catch (error) {
    console.error(error.message)
    process.exit(1)
  }
}
