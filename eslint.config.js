import fs from 'node:fs'
import path from 'node:path'
import { defineConfigWithVueTs, vueTsConfigs } from '@vue/eslint-config-typescript'
import pluginVue from 'eslint-plugin-vue'

import { translationRule, UNTRANSLATED_ATTRIBUTES } from './scripts/translation-rule.mjs'

const oxlintConfig = JSON.parse(
  fs.readFileSync(path.join(import.meta.dirname, '.oxlintrc.json'), 'utf8'),
)
const oxlintVueRules = Object.fromEntries(
  Object.entries(oxlintConfig.rules)
    .filter(([rule, value]) => rule.startsWith('vue/') && value !== 'off')
    .map(([rule]) => [rule, 'off']),
)

export default defineConfigWithVueTs(
  {
    ignores: [
      'frontend/dist/**',
      'frontend/packages/collab-prosemirror/dist/**',
      'node_modules/**',
      'tools/oxlint/anti-slop/**',
      'frontend/auto-imports.d.ts',
      'frontend/components.d.ts',
      'frontend/src/**/generated.ts',
      'frontend/src/apps/drive/legacy/**',
    ],
  },
  pluginVue.configs['flat/essential'].map((entry) => ({ ...entry, files: ['**/*.vue'] })),
  vueTsConfigs.base.map((entry) => ({ ...entry, files: ['**/*.vue'] })),
  {
    files: ['**/*.vue'],
    rules: {
      ...oxlintVueRules,
      'vue/multi-word-component-names': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
        },
      ],
    },
  },
  {
    files: ['frontend/src/**/*.vue'],
    ignores: ['**/*.test.*', '**/*.spec.*', '**/__tests__/**'],
    plugins: {
      suite: {
        rules: {
          'translated-text': translationRule(UNTRANSLATED_ATTRIBUTES, { templateOnly: true }),
        },
      },
    },
    rules: {
      'suite/translated-text': 'error',
      'vue/no-bare-strings-in-template': [
        'error',
        {
          attributes: { '/.+/': UNTRANSLATED_ATTRIBUTES },
          directives: [],
          allowlist: ['/^[\\p{N}\\p{P}\\p{S}\\s]+$/u'],
        },
      ],
    },
  },
)
