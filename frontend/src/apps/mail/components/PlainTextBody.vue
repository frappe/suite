<template>
  <div v-on="askBeforeLinks ? { clickCapture: holdLink, auxclickCapture: holdLink } : {}">
    <template v-for="(segment, index) in segments" :key="index">
      <template v-if="segment.kind === 'quote'">
        <button
          type="button"
          class="border-outline-gray-2 text-ink-gray-5 hover:bg-surface-gray-2 active:bg-surface-gray-2 my-3 inline-flex h-6 items-center gap-1.5 rounded-full border px-2.5 text-sm [-webkit-tap-highlight-color:transparent] max-sm:h-8 max-sm:px-3 max-sm:text-base"
          :aria-expanded="expanded.has(index)"
          @click="toggle(index)"
        >
          <span class="lucide-ellipsis size-3.5" aria-hidden="true" />
          {{ expanded.has(index) ? __('Hide quoted text') : __('Show quoted text') }}
        </button>
        <div v-if="expanded.has(index)">
          <LinkifiedText
            v-for="(block, level) in segment.blocks"
            :key="level"
            :text="block.text"
            class="border-outline-gray-2 text-ink-gray-6 my-1 border-l pl-3"
            :style="{ marginLeft: (block.depth - 1) * 12 + 'px' }"
            :term
          />
        </div>
      </template>
      <LinkifiedText
        v-else-if="segment.kind === 'signature'"
        :text="segment.blocks[0].text"
        class="text-ink-gray-5 mt-3"
        :term
      />
      <LinkifiedText
        v-else
        :text="segment.blocks[0].text"
        :term
        :marks="dates[index]"
        :mark-label="__('Create event')"
        @pick="emit('pickDate', dates[index][$event])"
      />
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import { mailReader, useMailDates } from '@/apps/mail/composables/useMailDates'
import type { NamedDate } from '@/apps/mail/utils/mailDates'
import { groupPlainText, withoutQuoteLead } from '@/apps/mail/utils/plainTextBlocks'
import LinkifiedText from '@/components/LinkifiedText.vue'

const { text, term, sentAt, askBeforeLinks } = defineProps<{
  text?: string | null
  term?: string
  sentAt?: string
  askBeforeLinks?: boolean
}>()
const emit = defineEmits<{ pickDate: [date: NamedDate]; openLink: [url: string] }>()

const holdLink = (event: MouseEvent) => {
  if (event.button > 1 || !(event.target instanceof Element)) return
  const url = event.target.closest('a')?.href
  if (!url || !/^https?:/i.test(url)) return
  event.preventDefault()
  emit('openLink', url)
}
const segments = computed(() => groupPlainText(text ?? ''))

const mailDates = useMailDates()
const dates = computed(() =>
  segments.value.map((segment, index) => {
    if (!sentAt || !mailDates.value || segment.kind !== 'body') return []
    const leadsIntoQuote = segments.value[index + 1]?.kind === 'quote'
    const words = leadsIntoQuote ? withoutQuoteLead(segment.blocks[0].text) : segment.blocks[0].text
    return mailDates.value.findMailDates(words, sentAt, mailReader())
  }),
)
const expanded = ref(new Set<number>())

watch(
  () => text,
  () => (expanded.value = new Set()),
)

const toggle = (index: number) => {
  const next = new Set(expanded.value)
  if (!next.delete(index)) next.add(index)
  expanded.value = next
}
</script>
