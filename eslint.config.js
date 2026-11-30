import path from 'node:path'
import { defineConfigWithVueTs, vueTsConfigs } from '@vue/eslint-config-typescript'
import prettier from 'eslint-config-prettier'
import oxlint from 'eslint-plugin-oxlint'
import pluginVue from 'eslint-plugin-vue'
import globals from 'globals'

const config = defineConfigWithVueTs(
  {
    ignores: [
      'frontend/dist/**',
      'frontend/dist-recorder/**',
      'frontend/packages/collab-prosemirror/dist/**',
      'node_modules/**',
      'tools/oxlint/anti-slop/**',
      'frontend/auto-imports.d.ts',
      'frontend/components.d.ts',
      'frontend/src/**/generated.ts',
      'frontend/src/apps/drive/legacy/**',
    ],
  },
  {
    files: ['**/*.{js,mjs,cjs,ts,mts,tsx,vue}'],
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
    },
  },
  pluginVue.configs['flat/recommended'],
  vueTsConfigs.recommended,
  {
    rules: {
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
    files: ['frontend/src/**/*.{js,ts,vue}'],
    ignores: ['frontend/src/platform/random-id/index.ts', 'frontend/src/**/*.test.{js,ts}'],
    rules: {
      'no-restricted-properties': [
        'error',
        {
          object: 'crypto',
          property: 'randomUUID',
          message:
            'Use randomId() from @/platform/random-id: crypto.randomUUID is missing on sites served over plain HTTP.',
        },
      ],
    },
  },
  prettier,
)

export default [
  ...config,
  ...oxlint.buildFromOxlintConfigFile(path.join(import.meta.dirname, '.oxlintrc.json')),
]
