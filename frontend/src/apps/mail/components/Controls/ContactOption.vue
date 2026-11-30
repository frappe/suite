<template>
  <div class="min-w-0" :class="{ 'space-y-0.5': size === 'md' }">
    <div class="text-ink-gray-8 truncate leading-tighter" :class="{ 'text-base': size === 'md' }">
      <template v-for="(part, i) in highlight(contact.display_name || contact.email)" :key="i">
        <span v-if="part.match" class="!font-medium">{{ part.text }}</span>
        <template v-else>{{ part.text }}</template>
      </template>
    </div>
    <div
      v-if="contact.display_name"
      class="text-ink-gray-6 truncate leading-tighter"
      :class="{ 'text-sm': size === 'md' }"
    >
      <template v-for="(part, i) in highlight(contact.email)" :key="i">
        <span v-if="part.match" class="text-ink-gray-8 !font-medium">{{ part.text }}</span>
        <template v-else>{{ part.text }}</template>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { DraftRecipient } from '@/apps/mail/types'

const { query = '' } = defineProps<{
  contact: DraftRecipient
  size?: 'sm' | 'md'
  query?: string
}>()

const highlight = (text: string) => {
  const needle = query.trim()
  const found = needle
    ? new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'iu').exec(text)
    : null
  if (!found) return [{ text, match: false }]
  const end = found.index + found[0].length
  return [
    { text: text.slice(0, found.index), match: false },
    { text: text.slice(found.index, end), match: true },
    { text: text.slice(end), match: false },
  ].filter((part) => part.text)
}
</script>
