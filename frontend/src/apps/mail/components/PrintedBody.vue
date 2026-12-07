<template>
  <div ref="host" class="printed-body" />
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, useTemplateRef } from 'vue'

import { extractQuotedContent } from '@/apps/mail/utils'
import { sanitizeEmailHtml } from '@/apps/mail/utils/sanitizeEmail'

const { html, blockRemote } = defineProps<{ html: string; blockRemote: boolean }>()
const emit = defineEmits<{ settled: [] }>()

const IMAGE_WAIT_MS = 10_000

const STYLE = `
  :host { display: block; }
  img { max-width: 100%; height: auto; }
  img[data-blocked-image] { display: none; }
  table { max-width: 100%; }
  pre, code { white-space: pre-wrap; }
  * { position: static !important; }
`

const host = useTemplateRef<HTMLDivElement>('host')
let timer: ReturnType<typeof setTimeout> | undefined

onMounted(() => {
  const element = host.value
  if (!element) return
  const root = element.attachShadow({ mode: 'open' })
  const body = sanitizeEmailHtml(extractQuotedContent(html).html_body || html, blockRemote)
  root.innerHTML = `<style>${STYLE}</style><div>${body}</div>`

  const pending = new Set(
    [...root.querySelectorAll('img')].filter((image) => !image.complete && image.src),
  )
  const settle = () => {
    clearTimeout(timer)
    emit('settled')
  }
  if (!pending.size) return settle()
  for (const image of pending) {
    const done = () => {
      pending.delete(image)
      if (!pending.size) settle()
    }
    image.addEventListener('load', done, { once: true })
    image.addEventListener('error', done, { once: true })
  }
  timer = setTimeout(settle, IMAGE_WAIT_MS)
})
onUnmounted(() => clearTimeout(timer))
</script>
