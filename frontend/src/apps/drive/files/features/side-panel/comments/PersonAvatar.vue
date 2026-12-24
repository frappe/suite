<template>
  <Avatar v-if="image" :image="image" :label="name" :size shape="circle" />
  <span
    v-else
    class="peer-colour inline-flex shrink-0 items-center justify-center rounded-full font-medium"
    :class="INITIALS_CLASS[size]"
    :style="colourStyle(personColour(user))"
    :data-initials="initialsOf(name)"
    aria-hidden="true"
  />
</template>

<script setup lang="ts">
import { Avatar } from 'frappe-ui'

import { colourStyle, personColour } from '@/platform/collab/colours'
import { initialsOf } from '@/platform/collab/peers'

const INITIALS_CLASS = { xs: 'size-4 text-[8px]', sm: 'size-5 text-[10px]' }

const { size = 'sm' } = defineProps<{
  user: string
  name: string
  image?: string | null
  size?: 'xs' | 'sm'
}>()
</script>

<style scoped>
.peer-colour {
  background-color: var(--peer-tint);
  color: var(--peer-ink);
}

.peer-colour::before {
  content: attr(data-initials);
}
</style>
