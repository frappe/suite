import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('./comment-policy.mjs', import.meta.url))

function repository(t, files) {
  const cwd = mkdtempSync(join(tmpdir(), 'suite-comments-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', args, { cwd, stdio: 'pipe' })
  const write = (path, content) => {
    const target = join(cwd, path)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, content)
  }
  git('init', '--quiet')
  for (const [path, content] of Object.entries(files)) write(path, content)
  git('add', '.')
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'baseline')
  const run = (mode, ...args) =>
    spawnSync(process.execPath, [script, mode, ...args], {
      cwd,
      encoding: 'utf8',
    })
  return { git, write, run }
}

test('inventory identifies comments in source and embedded blocks without counting literals', (t) => {
  const repo = repository(t, {
    'example.ts': 'const url = "https://example.org"\nconst pat = /[//]/\n// JS comment\n',
    'example.py': 'text = """\n# inside a string\n"""\nx = 1  # inline Python\n',
    'example.vue':
      '<!-- component -->\n<template><div><!-- template --></div></template>\n' +
      '<script setup lang="ts">const n: number = 1 // Vue script\n</script>\n' +
      '<style>.a { color: /* Vue style */ red; }</style>\n',
    'example.html': '<!-- HTML --><script>const text = "<!-- literal -->"; // embedded\n</script>',
  })

  const result = repo.run('inventory')
  assert.equal(result.status, 0, result.stderr)
  const comments = result.stdout
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  assert.deepEqual(
    comments.map(({ path, start, text, standalone }) => [path, start, text, standalone]),
    [
      ['example.html', 1, '<!-- HTML -->', false],
      ['example.html', 1, '// embedded', false],
      ['example.py', 4, '# inline Python', false],
      ['example.ts', 3, '// JS comment', true],
      ['example.vue', 1, '<!-- component -->', true],
      ['example.vue', 2, '<!-- template -->', false],
      ['example.vue', 3, '// Vue script', false],
      ['example.vue', 5, '/* Vue style */', false],
    ],
  )
})

test('check rejects existing prose anywhere while preserving tooling and vendored files', (t) => {
  const repo = repository(t, {
    'suite/shared.py': '#!/usr/bin/env python3\nsample = "а"  # noqa: RUF001\n',
    'frontend/src/env.d.ts': '/// <reference types="vite/client" />\n',
    'frontend/src/shared.js': '/** @type {number} */\nexport const count = 1\n// Ordinary prose\n',
    'frontend/src/Attribute.vue': '<template><div :title="&quot;/* literal */&quot;" /></template>',
    'tools/oxlint/anti-slop/rules/example.ts': '// Upstream prose\nexport {}\n',
    'suite/shared.html': '<!--[if mso]><table></table><![endif]-->',
    'frontend/packages/collab-prosemirror/dist/y-tiptap.js': '// Upstream prose\nexport {}\n',
  })
  const result = repo.run('check')
  assert.equal(result.status, 1)
  assert.equal(
    result.stderr.trim(),
    'frontend/src/shared.js:3: ordinary code comments are prohibited',
  )

  repo.write('frontend/src/shared.js', '/** @type {number} */\nexport const count = 1\n')
  const clean = repo.run('check')
  assert.equal(clean.status, 0, clean.stderr)
})

test('inventory catches Vue expression comments and scans conditional Jinja scripts', (t) => {
  const repo = repository(t, {
    'example.vue':
      '<template><div :title="&quot;sample&quot; + /* binding */ name">' +
      '{{ &quot;sample&quot; + /* interpolation */ name }}</div></template>',
    'suite/example.html':
      '<script>const opts = [{% if enabled %}"enabled" /* enabled */{% else %}"disabled" /* disabled */{% endif %}];</script>',
  })
  const result = repo.run('inventory')
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(
    result.stdout
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line).text),
    ['/* binding */', '/* interpolation */', '/* enabled */', '/* disabled */'],
  )
})

test('check allows targeted oxlint/oxfmt directives but rejects blanket disables and policy bypasses', (t) => {
  const repo = repository(t, {
    'frontend/src/ok.ts':
      '// oxfmt-ignore\n// oxlint-disable-next-line typescript/no-explicit-any -- boundary\nexport const x = 1\n',
    'frontend/src/bypass-translation.ts':
      '// oxlint-disable-next-line suite/translated-text\nexport const y = 1\n',
    'frontend/src/bypass-api.ts':
      '// oxlint-disable-next-line no-restricted-globals\nexport const z = 1\n',
    'frontend/src/bypass-blanket.ts':
      '// oxlint-disable-next-line -- suppress all\nexport const w = 1\n',
    'frontend/src/bypass-eslint-blanket.vue':
      '<script setup lang="ts">\n/* eslint-disable */\nexport const v = 1\n</script>\n',
    'frontend/src/bypass-eslint-config.vue':
      '<script setup lang="ts">\n/* eslint suite/translated-text: "off" */\nexport const u = 1\n</script>\n',
    'frontend/src/bypass-license.ts':
      '// oxlint-disable-next-line -- @license\nexport const t = 1\n',
  })
  const result = repo.run('check')
  assert.equal(result.status, 1)
  assert.deepEqual(
    result.stderr.trim().split('\n').sort(),
    [
      'frontend/src/bypass-api.ts:1: ordinary code comments are prohibited',
      'frontend/src/bypass-blanket.ts:1: ordinary code comments are prohibited',
      'frontend/src/bypass-eslint-blanket.vue:2: ordinary code comments are prohibited',
      'frontend/src/bypass-eslint-config.vue:2: ordinary code comments are prohibited',
      'frontend/src/bypass-license.ts:1: ordinary code comments are prohibited',
      'frontend/src/bypass-translation.ts:1: ordinary code comments are prohibited',
    ],
  )
})
