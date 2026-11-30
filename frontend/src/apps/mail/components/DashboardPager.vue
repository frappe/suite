<template>
  <div ref="footer" class="h-px shrink-0" aria-hidden="true" />
</template>

<script setup lang="ts">
import { useIntersectionObserver } from '@vueuse/core'
import { ref, useTemplateRef, watch } from 'vue'

const {
  count,
  hasMore,
  loading = false,
} = defineProps<{
  count: number
  hasMore: boolean
  loading?: boolean
}>()
const emit = defineEmits<{ loadMore: [] }>()

const footer = useTemplateRef<HTMLElement>('footer')
const inView = ref(false)
let requestedAt: number | null = null
useIntersectionObserver(
  footer,
  ([entry]) => {
    inView.value = entry?.isIntersecting ?? false
    if (!inView.value) requestedAt = null
  },
  { rootMargin: '200px' },
)
watch(
  () => inView.value && hasMore && !loading,
  (ready) => {
    if (!ready || requestedAt === count) return
    requestedAt = count
    emit('loadMore')
  },
)
</script>
