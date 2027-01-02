import { eslintCompatPlugin } from '@oxlint/plugins'

import { translationRule, UNTRANSLATED_ATTRIBUTES } from '../../../scripts/translation-rule.mjs'

const suitePlugin = eslintCompatPlugin({
  meta: { name: 'suite' },
  rules: {
    'translated-text': translationRule(UNTRANSLATED_ATTRIBUTES, { scriptOnly: true }),
  },
})

export default suitePlugin
