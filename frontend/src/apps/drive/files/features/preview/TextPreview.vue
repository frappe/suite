<script setup lang="ts">
import { refDebounced, useEventListener } from '@vueuse/core'
import { Spinner } from 'frappe-ui'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'

import { translate as __ } from '@/platform/translation'

import type { TextLanguage } from '../../internal/previewKind'
import type { CodeView } from './codeView'
import PreviewFailed from './PreviewFailed.vue'
import PreviewFallback from './PreviewFallback.vue'
import { loadTextContent, TEXT_PREVIEW_LIMIT, type TextContent } from './textContent'

const props = defineProps<{
  src: string
  download: string
  size: number
  language: TextLanguage
  title: string
  rendered?: boolean
}>()

const content = ref<TextContent | null>(null)
const slow = refDebounced(
  computed(() => content.value === null),
  300,
)
const html = ref<string | null>(null)
const host = ref<HTMLElement | null>(null)
let view: CodeView | null = null
let controller: AbortController | null = null
let showing = 0

const LIMIT_MB = TEXT_PREVIEW_LIMIT / 1024 / 1024

async function load() {
  controller?.abort()
  const own = (controller = new AbortController())
  content.value = null
  let loaded: TextContent
  try {
    loaded = await loadTextContent(props.src, props.size, own.signal)
  } catch {
    return
  }
  if (!own.signal.aborted) content.value = loaded
}

async function show() {
  const own = ++showing
  view?.destroy()
  view = null
  html.value = null
  const loaded = content.value
  if (loaded?.status !== 'ready') return
  if (props.rendered) {
    const { renderMarkdown } = await import('./markdown')
    if (own === showing) html.value = renderMarkdown(loaded.text)
    return
  }
  const { mountCodeView } = await import('./codeView')
  await nextTick()
  if (own !== showing || !host.value) return
  const mounted = await mountCodeView(host.value, {
    text: loaded.text,
    language: props.language,
    label: props.title,
  })
  if (own !== showing) mounted.destroy()
  else view = mounted
}

watch(() => [props.src, props.size] as const, load, { immediate: true })
watch(() => [content.value, props.language, props.rendered] as const, show)

onBeforeUnmount(() => {
  controller?.abort()
  showing += 1
  view?.destroy()
})

async function openPlace(event: MouseEvent) {
  const link = event.target instanceof Element ? event.target.closest("a[href^='#']") : null
  const article = event.currentTarget
  if (!link || !(article instanceof HTMLElement)) return
  event.preventDefault()
  const { placeFor } = await import('./markdown')
  placeFor(article, link.getAttribute('href') ?? '')?.scrollIntoView({ block: 'start' })
}

useEventListener(window, 'keydown', (event: KeyboardEvent) => {
  if (!view || view.hasFocus() || event.defaultPrevented) return
  if (
    !(event.metaKey || event.ctrlKey) ||
    event.altKey ||
    event.shiftKey ||
    event.key.toLowerCase() !== 'f'
  )
    return
  if (document.activeElement && document.activeElement !== document.body) return
  event.preventDefault()
  view.find()
})
</script>

<template>
  <div v-if="content?.status === 'ready' && rendered" class="min-h-0 flex-1 overflow-auto">
    <article
      v-if="html !== null"
      class="prose prose-v3 mx-auto max-w-3xl px-5 py-6 sm:px-8 sm:py-10 [&_p+p]:mt-[0.75em]"
      v-html="html"
      @click="openPlace"
    />
  </div>
  <div v-else-if="content?.status === 'ready'" ref="host" class="min-h-0 flex-1 overflow-hidden" />
  <Spinner v-else-if="content === null && slow" size="lg" theme="gray" class="m-auto" />
  <PreviewFallback
    v-else-if="content?.status === 'too-large'"
    :title="__('Too large to preview')"
    :message="`This file is over ${LIMIT_MB} MB. Download it to open it.`"
    :download="download"
  />
  <PreviewFallback
    v-else-if="content?.status === 'unreadable'"
    :title="__('No preview')"
    message="This file is not plain text. Download it to open it."
    :download="download"
  />
  <PreviewFailed v-else-if="content?.status === 'failed'" :download="download" />
</template>
