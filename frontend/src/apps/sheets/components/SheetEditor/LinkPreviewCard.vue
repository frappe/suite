<template>
  <FloatingPanel
    v-if="open"
    kind="card"
    class="sn-lp-card w-85 overflow-hidden"
    :style="style"
    @mouseenter="$emit('enter')"
    @mouseleave="$emit('leave')"
    @mousedown.stop
    @click.stop
  >
    <div class="flex items-center gap-2.5 p-2.5 pl-3">
      <span
        class="flex h-7 w-7 shrink-0 items-center justify-center rounded-4 bg-surface-gray-2 text-ink-gray-5"
      >
        <img
          v-if="preview.favicon && !faviconFailed"
          :src="preview.favicon"
          alt=""
          class="h-5 w-5 rounded-1"
          @error="faviconFailed = true"
        />
        <Spinner v-else-if="preview.loading" class="h-3.5 w-3.5" />
        <span v-else class="lucide-globe h-4 w-4" aria-hidden="true" />
      </span>

      <div class="min-w-0 flex-1">
        <Tooltip :text="url">
          <a
            class="block truncate text-sm font-medium text-ink-gray-8 hover:underline"
            :href="url"
            target="_blank"
            rel="noopener noreferrer"
            @click.prevent="$emit('open')"
            >{{ titleText }}</a
          >
        </Tooltip>
        <div class="truncate text-xs text-ink-gray-5">{{ hostText }}</div>
      </div>

      <div class="flex shrink-0 items-center gap-0.5">
        <Button
          variant="ghost"
          size="sm"
          :icon="copied ? 'lucide-check' : 'lucide-copy'"
          :aria-label="__('Copy link')"
          :tooltip="copied ? __('Copied') : __('Copy link')"
          @click="copyUrl"
        />
        <Button
          v-if="canEdit"
          :aria-label="__('Edit link')"
          variant="ghost"
          size="sm"
          icon="lucide-pencil"
          :tooltip="__('Edit link')"
          @click="$emit('edit')"
        />
        <Button
          v-if="canEdit"
          :aria-label="__('Remove link')"
          variant="ghost"
          size="sm"
          icon="lucide-unlink"
          :tooltip="__('Remove link')"
          @click="$emit('unlink')"
        />
      </div>
    </div>

    <p
      v-if="preview.description"
      class="line-clamp-2 px-3 pb-2.5 text-xs leading-relaxed text-ink-gray-6"
    >
      {{ preview.description }}
    </p>

    <div
      v-if="showReplaceOffer"
      class="flex items-center justify-between gap-2 border-t border-outline-gray-2 bg-surface-gray-1 px-3 py-2"
    >
      <span class="text-xs text-ink-gray-6">{{ __('Replace URL with its title?') }}</span>
      <Button variant="subtle" size="sm" :label="__('Replace')" @click="$emit('replace')" />
    </div>
  </FloatingPanel>
</template>

<script setup lang="ts">
import { Button, Spinner, Tooltip } from 'frappe-ui'
import { computed, ref, watch } from 'vue'

import { translate as __ } from '@/platform/translation'

import { showFailure } from './feedback'
import FloatingPanel from './FloatingPanel.vue'

interface LinkPreview {
  favicon?: string
  loading?: boolean
  title?: string
  host?: string
  description?: string
}

const props = withDefaults(
  defineProps<{
    open?: boolean
    anchor?: { x: number; y: number } | null
    url?: string
    preview?: LinkPreview
    canEdit?: boolean
    offerReplace?: boolean
  }>(),
  {
    open: false,
    anchor: null,
    url: '',
    preview: () => ({}),
    canEdit: false,
    offerReplace: false,
  },
)
defineEmits<{
  open: []
  edit: []
  unlink: []
  replace: []
  enter: []
  leave: []
}>()

const copied = ref(false)
const faviconFailed = ref(false)

watch(
  () => props.url,
  () => {
    copied.value = false
    faviconFailed.value = false
  },
)

const titleText = computed(() => props.preview.title || props.url)

const hostText = computed(() => {
  if (props.preview.loading) return 'Loading preview…'
  if (props.preview.host) return props.preview.host
  return props.url.replace(/^(https?:\/\/|mailto:)/i, '')
})

const showReplaceOffer = computed(
  () => props.offerReplace && props.canEdit && !!props.preview.title && !props.preview.loading,
)

async function copyUrl() {
  try {
    await navigator.clipboard?.writeText(props.url)
  } catch (error) {
    showFailure(__("Couldn't copy the link"), error)
    return
  }
  copied.value = true
  setTimeout(() => {
    copied.value = false
  }, 1500)
}

const style = computed(() => {
  if (!props.anchor) return { display: 'none' }
  return { left: `${props.anchor.x}px`, top: `${props.anchor.y}px` }
})
</script>

<style scoped>
.sn-lp-card {
  transform-origin: top left;
  animation: sn-lp-rise 120ms ease-out;
}
@keyframes sn-lp-rise {
  from {
    transform: translateY(-4px) scale(0.98);
    opacity: 0;
  }
  to {
    transform: translateY(0) scale(1);
    opacity: 1;
  }
}
</style>
