import { spawn } from 'node:child_process'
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

const shares = Number(process.env.TYPECHECK_SHARES ?? 1)
// A list of changed files, to check only what they can affect.
const changes = process.env.TYPECHECK_CHANGED
const commands =
  shares > 1 || changes
    ? Array.from({ length: shares }, (_, index) => [
        'node',
        'scripts/vue-tsc-shard.mjs',
        configName,
        `${index + 1}/${shares}`,
        ...(changes ? [changes] : []),
      ])
    : [
        [
          'pnpm',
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
      ]

const check = ([command, ...args]) =>
  new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: appRoot,
      env: {
        ...process.env,
        NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --max-old-space-size=4096`.trim(),
      },
    })
    let output = ''
    for (const stream of [child.stdout, child.stderr])
      stream.setEncoding('utf8').on('data', (text) => (output += text))
    child.on('error', reject)
    child.on('close', (status, signal) => resolve({ status, signal, output }))
  })
const runs = await Promise.all(commands.map(check))
const output = runs.map((run) => run.output).join('')
for (const run of runs) {
  if (run.signal) abort(`vue-tsc was terminated by ${run.signal}.`)
  if (![0, 1, 2].includes(run.status)) abort(`vue-tsc exited with status ${run.status}.`)
}

const errors = []
const checked = []
for (const line of output.split('\n')) {
  if (!line.trim()) continue
  if (changes && line.startsWith('checked ')) {
    checked.push(line.slice('checked '.length))
    continue
  }
  if (/^\s/.test(line) && errors.length) errors[errors.length - 1].push(line)
  else errors.push([line])
}

const diagnostic = /^(.+?)\(\d+,\d+\): error TS\d+:/
for (const run of runs)
  if (run.status !== 0 && !run.output.split('\n').some((line) => diagnostic.test(line)))
    abort(`vue-tsc exited with status ${run.status} and printed no diagnostics.`)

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
const onlyChecked = !changes || checked.includes('everything') ? undefined : checked
if (changes) console.log(`Checked ${onlyChecked?.length ?? 'all'} files.`)
console.log('Typecheck passed (0 errors in scope).')
if (compareBaseline('out-of-scope type error', outside, 'typecheck.json', onlyChecked)) process.exit(1)

function abort(message) {
  if (output.trim()) console.error(output.trim().split('\n').slice(-20).join('\n'))
  console.error(`\nTypecheck failed: ${message}`)
  process.exit(1)
}
