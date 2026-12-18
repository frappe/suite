import { spawn } from 'node:child_process'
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

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const args of contentBuilds) {
    await run('pnpm', args)
  }
}
