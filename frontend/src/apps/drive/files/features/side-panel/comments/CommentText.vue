<script setup lang="ts">
import { computed } from 'vue'

import { toParts, type CommentPart } from './commentMentions'
import { fullName } from './useUsers'

const props = defineProps<{
  content: string
  mentions?: string[]
}>()

const text = computed(() => toParts(props.content, props.mentions).map(shownText).join(''))

function shownText(part: CommentPart) {
  if (part.user === null) {
    return part.text
  }

  const name = fullName(part.user)
  return `@${name}`
}
</script>

<template>{{ text }}</template>
