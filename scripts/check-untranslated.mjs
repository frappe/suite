import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { defineConfigWithVueTs, vueTsConfigs } from '@vue/eslint-config-typescript'
import { ESLint } from 'eslint'
import pluginVue from 'eslint-plugin-vue'

import { appRoot } from './baseline.mjs'
import { translationRule } from './translation-rule.mjs'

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
    'message',
    'alt',
    'tooltip',
    'default-label',
  ],
}

const cacheLocation = path.join(appRoot, '.cache', '.untranslatedcache')
fs.mkdirSync(path.dirname(cacheLocation), { recursive: true })

const eslint = new ESLint({
  cwd: appRoot,
  overrideConfigFile: true,
  cache: true,
  cacheLocation,
  cacheStrategy: 'content',
  overrideConfig: defineConfigWithVueTs(
    { ignores: ['**/*.test.*', '**/*.spec.*', '**/__tests__/**'] },
    pluginVue.configs['flat/base'],
    vueTsConfigs.base,
    {
      files: ['**/*.{vue,js,ts,tsx}'],
      plugins: { suite: { rules: { 'translated-text': translationRule(ATTRIBUTES['/.+/']) } } },
      rules: { 'suite/translated-text': 'error' },
      linterOptions: { noInlineConfig: true },
    },
    {
      files: ['**/*.vue'],
      rules: {
        [RULE]: [
          'error',
          {
            attributes: ATTRIBUTES,
            directives: [],
            allowlist: ['/^[\\p{N}\\p{P}\\p{S}\\s]+$/u'],
          },
        ],
        'vue/block-lang': 'off',
        'vue/comment-directive': 'off',
      },
    },
  ),
})

const results = await eslint.lintFiles(['frontend/src/**/*.{vue,js,ts,tsx}'])
const report = await eslint.loadFormatter('stylish')
const failures = results.filter(({ errorCount }) => errorCount > 0)
if (failures.length) {
  console.error(report.format(failures))
  process.exitCode = 1
}
