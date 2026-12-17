<template>
  <div
    v-if="isHtml"
    class="break-words [&_a]:text-ink-blue-6 [&_a]:hover:underline [&_p]:m-0"
    v-html="sanitized"
  />
  <LinkifiedText v-else :text="text" />
</template>

<script setup lang="ts">
import DOMPurify from 'dompurify'
import { computed } from 'vue'

import LinkifiedText from '@/components/LinkifiedText.vue'

const { text } = defineProps<{ text?: string | null }>()

const ALLOWED_TAGS = [
  'a',
  'p',
  'br',
  'div',
  'span',
  'b',
  'strong',
  'i',
  'em',
  'u',
  's',
  'ul',
  'ol',
  'li',
  'blockquote',
  'code',
  'pre',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'table',
  'caption',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
]

const HTML_TAG_RE = new RegExp(`<(${ALLOWED_TAGS.join('|')})\\b[^>]*>`, 'i')

const isHtml = computed(() => HTML_TAG_RE.test(text ?? ''))

const sanitized = computed(() => {
  const clean = DOMPurify.sanitize(text ?? '', {
    ALLOWED_TAGS,
    ALLOWED_ATTR: ['href', 'title'],
  })
  const doc = new DOMParser().parseFromString(clean, 'text/html')
  doc.querySelectorAll('a').forEach((anchor) => {
    anchor.setAttribute('target', '_blank')
    anchor.setAttribute('rel', 'noopener noreferrer')
  })
  return doc.body.innerHTML
})
</script>
