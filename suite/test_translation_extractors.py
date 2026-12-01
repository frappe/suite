from io import BytesIO
from unittest import TestCase

from babel.messages.extract import extract
from frappe.gettext.translate import PYTHON_KEYWORDS

from suite.translation_extractors import extract_vue


class TestTranslationExtractors(TestCase):
    def test_extracts_vue_bindings_and_interpolations(self):
        source = rb"""
<template>
  <input :placeholder="
    __('Ask about {0}', [
      selectionLabel || __('your selection'),
    ])
  " />
  <p>{{ __('They can\'t look like cell references.',) }}</p>
  <span>{{ __('Open', null, 'status') }}</span>
  <Panel .title="
    __('Results for {0}', [
      query,
    ])
  ">
    <template #default="{ label = __('Can\'t find it.',) }">{{ label }}</template>
  </Panel>
</template>
<script setup lang="ts">
const message = __('Ready')
</script>
"""
        messages = {
            (message, context)
            for _, message, _, context in extract(extract_vue, BytesIO(source), keywords=PYTHON_KEYWORDS)
        }
        self.assertEqual(
            messages,
            {
                ("Ask about {0}", None),
                ("your selection", None),
                ("They can't look like cell references.", None),
                ("Open", "status"),
                ("Results for {0}", None),
                ("Can't find it.", None),
                ("Ready", None),
            },
        )
