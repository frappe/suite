import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const configName = 'tsconfig.typecheck.json'

const cache = process.env.CI ? null : prepareCache()
const run = spawnSync(
  process.execPath,
  [
    'node_modules/@typescript/native/bin/tsc',
    '-p',
    configName,
    '--pretty',
    'false',
    '--runExternalCode',
    ...(cache ? ['--incremental', '--tsBuildInfoFile', path.join(cache, 'tsbuildinfo')] : []),
  ],
  {
    cwd: appRoot,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    env: {
      ...process.env,
      SUITE_VUE_MAPPER_CACHE: cache ? path.join(cache, 'vue') : '',
    },
  },
)
if (run.error) throw run.error

if (run.signal) abort(`tsc was terminated by ${run.signal}.`)
if (![0, 1, 2].includes(run.status)) abort(`tsc exited with status ${run.status}.`)

const errors = []
for (const line of `${run.stdout}${run.stderr}`.split('\n')) {
  if (!line.trim()) continue
  if (/^\s/.test(line) && errors.length) errors[errors.length - 1].push(line)
  else errors.push([line])
}

const diagnostic = /^(.+?)\(\d+,\d+\): error (?:TS|vue)\d+:/
if (run.status !== 0 && !errors.some((error) => diagnostic.test(error[0]))) {
  abort(`tsc exited with status ${run.status} and printed no diagnostics.`)
}

const fileOf = (error) => error[0].match(diagnostic)?.[1]?.replaceAll('\\', '/')
const blocksChecking = /: error (?:TS1\d{3}|vue\d+):/
const projectErrors = errors.filter((error) => {
  const file = fileOf(error)
  return !file?.startsWith('node_modules/') || blocksChecking.test(error[0])
})

if (projectErrors.length) {
  console.error(projectErrors.map((error) => error.join('\n')).join('\n'))
  console.error(`\nTypecheck failed: ${projectErrors.length} error(s).`)
  process.exit(1)
}

console.log('Typecheck passed (0 errors).')

function prepareCache() {
  const hash = createHash('sha256')
  for (const file of [
    configName,
    'node_modules/.pnpm/lock.yaml',
    'tools/vue-mapper/package.json',
    'tools/vue-mapper/start.js',
  ]) {
    hash.update(fs.readFileSync(path.join(appRoot, file)))
  }
  const root = path.join(appRoot, '.cache/typecheck')
  const name = hash.digest('hex').slice(0, 16)
  fs.mkdirSync(path.join(root, name), { recursive: true })
  for (const entry of fs.readdirSync(root)) {
    if (entry !== name) fs.rmSync(path.join(root, entry), { recursive: true, force: true })
  }
  return path.join(root, name)
}

function abort(message) {
  const output = `${run.stdout}${run.stderr}`.trim()
  if (output) console.error(output.split('\n').slice(-20).join('\n'))
  console.error(`\nTypecheck failed: ${message}`)
  process.exit(1)
}
