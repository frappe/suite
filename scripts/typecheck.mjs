import { spawnSync } from 'node:child_process'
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

const run = spawnSync(
  'pnpm',
  [
    'exec',
    'vue-tsc',
    '-p',
    configName,
    '--pretty',
    'false',
    '--incremental',
    '--tsBuildInfoFile',
    '.cache/typecheck.tsbuildinfo',
  ],
  {
    cwd: appRoot,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    env: {
      ...process.env,
      NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --max-old-space-size=4096`.trim(),
    },
  },
)
if (run.error) throw run.error

if (run.signal) abort(`vue-tsc was terminated by ${run.signal}.`)
if (![0, 1, 2].includes(run.status)) abort(`vue-tsc exited with status ${run.status}.`)

const errors = []
for (const line of `${run.stdout}${run.stderr}`.split('\n')) {
  if (!line.trim()) continue
  if (/^\s/.test(line) && errors.length) errors[errors.length - 1].push(line)
  else errors.push([line])
}

const diagnostic = /^(.+?)\(\d+,\d+\): error TS\d+:/
if (run.status !== 0 && !errors.some((error) => diagnostic.test(error[0]))) {
  abort(`vue-tsc exited with status ${run.status} and printed no diagnostics.`)
}

const fileOf = (error) => error[0].match(diagnostic)?.[1]?.replaceAll('\\', '/')
const inScope = []
const outside = new Map()
for (const error of errors) {
  const file = fileOf(error)
  if (!file || /: error TS1\d{3}:/.test(error[0]) || scope.some((pattern) => pattern.test(file))) {
    inScope.push(error)
    continue
  }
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

function abort(message) {
  const output = `${run.stdout}${run.stderr}`.trim()
  if (output) console.error(output.split('\n').slice(-20).join('\n'))
  console.error(`\nTypecheck failed: ${message}`)
  process.exit(1)
}
