<template>
  <Avatar v-if="image" :image="image" :label="name" size="sm" shape="circle" />
  <span
    v-else
    class="peer-colour inline-flex size-5 shrink-0 items-center justify-center rounded-full text-[10px] font-medium"
    :style="colourStyle(personColour(user))"
    :data-initials="initialsOf(name)"
    aria-hidden="true"
  />
</template>

<script setup lang="ts">
import { Avatar } from 'frappe-ui'

import { colourStyle, personColour } from '@/platform/collab/colours'
import { initialsOf } from '@/platform/collab/peers'

defineProps<{ user: string; name: string; image?: string | null }>()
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
