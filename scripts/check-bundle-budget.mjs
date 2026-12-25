import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outputRoot = path.resolve(appRoot, 'suite/public/frontend')
const manifestName = '.vite/bundle-budget-manifest.json'
const manifestPath = path.join(outputRoot, manifestName)
const budgets = [
  { name: 'JavaScript', extension: '.js', limit: 400 * 1024 },
  { name: 'CSS', extension: '.css', limit: 75 * 1024 },
]
const bootSources = [
  'src/main.ts',
  'src/shell/ShellLayout.vue',
  'src/boot/config.ts',
  'src/platform/feedback/onDemand.ts',
]

if (!process.argv.includes('--built')) {
  const build = spawnSync('pnpm', ['exec', 'vite', 'build', '--manifest', manifestName], {
    cwd: appRoot,
    stdio: 'inherit',
  })
  if (build.status !== 0) process.exit(build.status || 1)
}
if (!fs.existsSync(manifestPath)) {
  console.error(`Vite did not emit ${manifestPath}.`)
  process.exit(1)
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
const entryKey = manifest['index.html']?.isEntry
  ? 'index.html'
  : Object.keys(manifest).find((key) => manifest[key].isEntry && manifest[key].src === 'index.html')
if (!entryKey) {
  console.error('The Vite manifest has no index.html entry.')
  process.exit(1)
}

const files = new Set()
const reached = new Set()
const visit = (key) => {
  if (reached.has(key)) return
  const chunk = manifest[key]
  if (!chunk)
    throw new Error(`The Vite manifest has no ${key}, which every page loads before it shows.`)
  reached.add(key)
  for (const file of [chunk.file, ...(chunk.css || [])]) files.add(file)
  for (const imported of chunk.imports || []) visit(imported)
}
for (const key of [entryKey, ...bootSources]) visit(key)
fs.rmSync(manifestPath, { force: true })

for (const { name, extension, limit } of budgets) {
  const sizes = [...files].flatMap((file) =>
    file.endsWith(extension)
      ? gzipSync(fs.readFileSync(path.join(outputRoot, file))).byteLength
      : [],
  )
  const bytes = sizes.reduce((total, size) => total + size, 0)
  console.log(
    `${name} before the first page: ${kibibytes(bytes)} KiB gzip in ${sizes.length} files (budget: ${kibibytes(limit)} KiB).`,
  )
  if (bytes <= limit) continue
  console.error(`${name} budget exceeded by ${kibibytes(bytes - limit)} KiB.`)
  process.exitCode = 1
}

function kibibytes(bytes) {
  return (bytes / 1024).toFixed(2)
}
