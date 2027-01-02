import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { ESLint } from 'eslint'

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const args = process.argv.slice(2)
const fix = args.includes('--fix')
const threadsArg = args.find((arg) => arg.startsWith('--threads='))
const files = args
  .filter((arg) => !arg.startsWith('--'))
  .map((arg) => relativeToApp(path.resolve(arg)))

const jsSourcePattern = /\.(?:[cm]?[jt]sx?|vue)$/

const errors = []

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
    errors.push(`oxlint terminated by ${run.signal}`)
    return
  }

  if (files.length && run.stdout.startsWith('No files found to lint.')) return

  let report
  try {
    report = JSON.parse(run.stdout)
  } catch {
    if (run.stderr.trim()) console.error(run.stderr.trim())
    if (run.stdout.trim()) console.error(run.stdout.trim())
    errors.push(`oxlint exited with status ${run.status} and invalid JSON output`)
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
    errors.push(`${location} ${diagnostic.message} [${rule}]`)
  }

  if (run.status !== 0 && errorCount === 0) {
    if (run.stderr.trim()) console.error(run.stderr.trim())
    errors.push(`oxlint exited with status ${run.status} without reporting error diagnostics`)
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
      errors.push(`${file}:${message.line}:${message.column} ${message.message} [${rule}]`)
    }
  }
}

runOxlint()
await runVueEslint()

if (errors.length) {
  console.error(`Lint failed with ${errors.length} error(s):`)
  for (const error of errors) console.error(`  ${error}`)
  process.exit(1)
}

console.log('Lint passed (0 errors).')

function relativeToApp(absolute) {
  return path.relative(appRoot, absolute).replaceAll('\\', '/')
}
