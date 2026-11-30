import path from 'node:path'
import process from 'node:process'
import { defineConfigWithVueTs, vueTsConfigs } from '@vue/eslint-config-typescript'
import { ESLint } from 'eslint'
import pluginVue from 'eslint-plugin-vue'

import { appRoot, compareBaseline } from './baseline.mjs'

const RULE = 'vue/no-bare-strings-in-template'

const ATTRIBUTES = {
  '/.+/': [
    'title',
    'aria-label',
    'aria-placeholder',
    'aria-roledescription',
    'aria-valuetext',
    'placeholder',
    'label',
    'description',
    'alt',
    'tooltip',
  ],
}

const eslint = new ESLint({
  cwd: appRoot,
  overrideConfigFile: true,
  overrideConfig: defineConfigWithVueTs(
    { ignores: ['frontend/src/apps/drive/legacy/**'] },
    pluginVue.configs['flat/base'],
    vueTsConfigs.base,
    {
      files: ['**/*.vue'],
      rules: { [RULE]: ['error', { attributes: ATTRIBUTES }] },
    },
  ),
})

const results = await eslint.lintFiles(['frontend/src/**/*.vue'])
const findings = new Map()
for (const result of results) {
  const file = path.relative(appRoot, result.filePath).replaceAll('\\', '/')
  for (const message of result.messages) {
    if (message.ruleId !== RULE) {
      if (message.fatal) throw new Error(`${file}:${message.line} ${message.message}`)
      continue
    }
    if (!findings.has(file)) findings.set(file, [])
    findings.get(file).push(`${file}:${message.line}:${message.column} ${message.message}`)
  }
}

if (compareBaseline('untranslated text', findings, 'untranslated.json')) {
  process.exitCode = 1
}
