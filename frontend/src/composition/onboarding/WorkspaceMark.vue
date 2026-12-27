<script setup lang="ts">
import { computed, ref, watch } from 'vue'

const {
  name,
  logo,
  size = 'md',
} = defineProps<{
  name: string
  logo?: string | null
  size?: 'md' | 'lg'
}>()

const logoFailed = ref(false)
watch(
  () => logo,
  () => {
    logoFailed.value = false
  },
)

const initial = computed(() => name.trim().charAt(0).toUpperCase())
const box = computed(() =>
  size === 'lg' ? 'size-16 rounded-5 text-2xl' : 'size-8 rounded-[8px] text-base',
)
</script>

<template>
  <img
    v-if="logo && !logoFailed"
    :src="logo"
    :alt="__('{0} logo', [name])"
    class="shrink-0 object-contain"
    :class="box"
    draggable="false"
    @error="logoFailed = true"
  />
  <div
    v-else
    class="flex shrink-0 items-center justify-center bg-surface-gray-7 font-semibold text-ink-gray-1"
    :class="box"
    role="img"
    :aria-label="name"
  >
    <span v-if="initial" aria-hidden="true">{{ initial }}</span>
    <span v-else class="lucide-building-2 size-1/2" aria-hidden="true" />
  </div>
</template>
