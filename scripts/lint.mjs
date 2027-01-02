import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { ESLint } from 'eslint'

import { appRoot, compareBaseline } from './baseline.mjs'

const args = process.argv.slice(2)
const fix = args.includes('--fix')
const threadsArg = args.find((arg) => arg.startsWith('--threads='))
const files = args
  .filter((arg) => !arg.startsWith('--'))
  .map((arg) => relativeToApp(path.resolve(arg)))

const oxlintBaselineRules = new Map([
  ['typescript(no-explicit-any)', '@typescript-eslint/no-explicit-any'],
  ['typescript(no-empty-object-type)', '@typescript-eslint/no-empty-object-type'],
  ['eslint(no-unused-expressions)', '@typescript-eslint/no-unused-expressions'],
  ['eslint(no-unused-vars)', '@typescript-eslint/no-unused-vars'],
  ['eslint(prefer-const)', 'prefer-const'],
])
const vueBaselineRules = new Set([
  'vue/block-lang',
  'vue/no-mutating-props',
  '@typescript-eslint/no-unused-vars',
])
const jsSourcePattern = /\.(?:[cm]?[jt]sx?|vue)$/

const hardErrors = []
const baselinedErrors = new Map()

function recordBaselined(key, detail) {
  if (!baselinedErrors.has(key)) baselinedErrors.set(key, [])
  baselinedErrors.get(key).push(detail)
}

function runOxlint() {
  const targets = files.length ? files.filter((file) => jsSourcePattern.test(file)) : ['.']
  if (!targets.length) return

  const oxlintArgs = ['--quiet', '--disable-nested-config', '--format', 'json']
  if (fix) oxlintArgs.push('--fix')
  if (threadsArg) oxlintArgs.push(threadsArg)
  oxlintArgs.push(...targets)

  const run = spawnSync(path.join(appRoot, 'node_modules/.bin/oxlint'), oxlintArgs, {
    cwd: appRoot,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
  if (run.error) throw run.error
  if (run.signal) {
    hardErrors.push(`oxlint terminated by ${run.signal}`)
    return
  }

  if (files.length && run.stdout.startsWith('No files found to lint.')) return

  let report
  try {
    report = JSON.parse(run.stdout)
  } catch {
    if (run.stderr.trim()) console.error(run.stderr.trim())
    if (run.stdout.trim()) console.error(run.stdout.trim())
    hardErrors.push(`oxlint exited with status ${run.status} and invalid JSON output`)
    return
  }

  let errorCount = 0
  for (const diagnostic of report.diagnostics ?? []) {
    if (diagnostic.severity !== 'error') continue
    errorCount += 1
    const file = diagnostic.filename
      ? relativeToApp(path.resolve(appRoot, diagnostic.filename))
      : '<config>'
    const span = diagnostic.labels?.[0]?.span
    const location = span ? `${file}:${span.line}:${span.column}` : file
    const rule = diagnostic.code ?? 'oxlint'
    const detail = `${location} ${diagnostic.message} [${rule}]`
    const baselineRule = oxlintBaselineRules.get(rule)
    if (baselineRule) {
      recordBaselined(`${file}|${baselineRule}`, detail)
    } else {
      hardErrors.push(detail)
    }
  }

  if (run.status !== 0 && errorCount === 0) {
    if (run.stderr.trim()) console.error(run.stderr.trim())
    hardErrors.push(`oxlint exited with status ${run.status} without reporting error diagnostics`)
  }
}

async function runVueEslint() {
  const targets = files.length
    ? files.filter((file) => file.endsWith('.vue'))
    : ['frontend/**/*.vue']
  if (!targets.length) return

  const useCache = !fix && files.length === 0
  const cacheLocation = path.join(appRoot, '.cache', '.eslintcache')
  const coldRun = !useCache || !fs.existsSync(cacheLocation)
  if (useCache) fs.mkdirSync(path.dirname(cacheLocation), { recursive: true })

  const eslint = new ESLint({
    cwd: appRoot,
    fix,
    concurrency: coldRun && files.length === 0 ? (process.env.CI ? 'auto' : 2) : 'off',
    cache: useCache,
    cacheLocation,
    cacheStrategy: 'content',
  })
  const results = await eslint.lintFiles(targets)
  if (fix) await ESLint.outputFixes(results)

  for (const result of results) {
    const file = relativeToApp(result.filePath)
    for (const message of result.messages) {
      if (message.severity !== 2) continue
      const rule = message.ruleId ?? 'parse'
      const detail = `${file}:${message.line}:${message.column} ${message.message} [${rule}]`
      if (vueBaselineRules.has(rule)) {
        recordBaselined(`${file}|${rule}`, detail)
      } else {
        hardErrors.push(detail)
      }
    }
  }
}

runOxlint()
await runVueEslint()

if (hardErrors.length) {
  console.error(`Lint failed with ${hardErrors.length} error(s):`)
  for (const error of hardErrors) console.error(`  ${error}`)
  process.exit(1)
}

const failed = compareBaseline(
  'lint error',
  baselinedErrors,
  'eslint.json',
  files.length ? files : undefined,
)
if (failed) process.exitCode = 1

function relativeToApp(absolute) {
  return path.relative(appRoot, absolute).replaceAll('\\', '/')
}
