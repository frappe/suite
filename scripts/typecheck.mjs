import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { appRoot, compareBaseline } from './baseline.mjs'

const configName = 'tsconfig.typecheck.json'
const config = JSON.parse(fs.readFileSync(path.join(appRoot, configName), 'utf8'))

const scope = config.include.map((pattern) => {
  const folder = pattern.split('/**')[0]
  const source = folder
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('[^/]+')
  return new RegExp(`^${source}${pattern.includes('/**') ? '/' : '$'}`)
})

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
const inScope = []
const outside = new Map()
for (const error of errors) {
  const file = fileOf(error)
  if (
    !file ||
    /: error (?:TS1\d{3}|vue\d+):/.test(error[0]) ||
    scope.some((pattern) => pattern.test(file))
  ) {
    inScope.push(error)
    continue
  }
  if (file.startsWith('node_modules/')) continue
  if (!outside.has(file)) outside.set(file, [])
  outside.get(file).push(error[0])
}

if (inScope.length) {
  console.error(inScope.map((error) => error.join('\n')).join('\n'))
  console.error(`\nTypecheck failed: ${inScope.length} errors in scope.`)
  process.exit(1)
}
console.log('Typecheck passed (0 errors in scope).')
if (compareBaseline('out-of-scope type error', outside, 'typecheck.json')) process.exit(1)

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
