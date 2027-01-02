import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))

test('lint enforces selected anti-slop rules while permitting boundary validation', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'suite-anti-slop-'))
  try {
    const config = JSON.parse(readFileSync(path.join(root, '.oxlintrc.json'), 'utf8'))
    config.options.typeAware = false
    config.jsPlugins = config.jsPlugins.map((plugin) => ({
      ...plugin,
      specifier: path.resolve(root, plugin.specifier),
    }))
    writeFileSync(path.join(directory, 'config.json'), JSON.stringify(config))
    writeFileSync(
      path.join(directory, 'invalid.ts'),
      `
const known = { id: 'one' }
const erased: unknown = known
export const restored = erased as { id: string }
export const copied = [1, 2].reduce((acc, value) => Object.assign({}, acc, { [value]: value }), {})
export const chained = (known as unknown) as { id: string }
export const transformed = [1, 2].filter(value => value > 1).map(value => value * 2)
export const omitted = { ...(true ? { enabled: true } : {}) }
export function inspect(input: object) { return String(input) }
export const property = Reflect.get(known, 'id')
export const result = Reflect.apply(inspect, null, [known])
`,
    )
    writeFileSync(
      path.join(directory, 'valid.ts'),
      `
export function isName(value: unknown): value is string {
  return typeof value === 'string'
}
export const literal = 'ready' as const
`,
    )
    const lint = (file) =>
      spawnSync(
        path.join(root, 'node_modules/.bin/oxlint'),
        [
          '--config',
          path.join(directory, 'config.json'),
          '--format',
          'json',
          path.join(directory, file),
        ],
        { cwd: root, encoding: 'utf8' },
      )
    const invalid = lint('invalid.ts')
    assert.equal(invalid.status, 1, invalid.stderr)
    const errors = JSON.parse(invalid.stdout)
      .diagnostics.filter((diagnostic) => diagnostic.severity === 'error')
      .map((diagnostic) => diagnostic.code)
    assert.deepEqual([...new Set(errors)].sort(), [
      'anti-slop(no-array-filter-map)',
      'anti-slop(no-chained-type-assertions)',
      'anti-slop(no-conditional-empty-object-spread)',
      'anti-slop(no-known-value-widening)',
      'anti-slop(no-object-parameters)',
      'anti-slop(no-reduce-accumulator-copy)',
      'anti-slop(no-reflect-apply)',
      'anti-slop(no-reflect-get)',
      'anti-slop(no-widen-then-assert)',
      'anti-slop(require-safety-comment-for-type-assertion)',
    ])
    const valid = lint('valid.ts')
    assert.equal(valid.status, 0, valid.stderr)
    assert.deepEqual(JSON.parse(valid.stdout).diagnostics, [])
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('suite overrides reject bare feedback strings, crypto.randomUUID, and direct API transport calls', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'suite-oxlint-rules-'))
  try {
    const config = JSON.parse(readFileSync(path.join(root, '.oxlintrc.json'), 'utf8'))
    config.options.typeAware = false
    config.jsPlugins = config.jsPlugins.map((plugin) => ({
      ...plugin,
      specifier: path.resolve(root, plugin.specifier),
    }))
    writeFileSync(path.join(directory, 'config.json'), JSON.stringify(config))
    const srcDir = path.join(directory, 'frontend/src/apps/drive')
    mkdirSync(srcDir, { recursive: true })
    writeFileSync(
      path.join(srcDir, 'example.ts'),
      `
import { createResource } from 'frappe-ui'
import { toast } from '@/platform/feedback'
import { transport } from '@/platform/transport'
export async function notify() {
  toast.error('Bare error text')
  createResource({ url: '/api' })
  await transport.request('/api')
  await fetch('/api')
  return crypto.randomUUID()
}
`,
    )
    const run = spawnSync(
      path.join(root, 'node_modules/.bin/oxlint'),
      ['--config', path.join(directory, 'config.json'), '--format', 'json', srcDir],
      { cwd: directory, encoding: 'utf8' },
    )
    assert.equal(run.status, 1, run.stderr)
    const errors = JSON.parse(run.stdout)
      .diagnostics.filter((diagnostic) => diagnostic.severity === 'error')
      .map((diagnostic) => diagnostic.code)
    assert.deepEqual([...new Set(errors)].sort(), [
      'eslint(no-restricted-globals)',
      'eslint(no-restricted-imports)',
      'eslint(no-restricted-properties)',
      'suite(translated-text)',
    ])
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
