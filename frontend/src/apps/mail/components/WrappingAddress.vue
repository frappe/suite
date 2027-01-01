<template>
  <span class="whitespace-normal [overflow-wrap:anywhere]"
    >{{ email.slice(0, at) }}<wbr />{{ email.slice(at) }}</span
  >
</template>

<script setup lang="ts">
import { computed } from 'vue'

const { email } = defineProps<{ email: string }>()

const at = computed(() => Math.max(email.lastIndexOf('@'), 0))
</script>
