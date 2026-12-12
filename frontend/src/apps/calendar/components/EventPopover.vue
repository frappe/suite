<template>
  <PopoverRoot :open="open" @update:open="(value) => !value && emit('close')">
    <PopoverAnchor :reference="anchor ?? undefined" class="hidden" />
    <PopoverPortal>
      <PopoverContent
        class="z-50"
        :side="side"
        align="center"
        :side-offset="4"
        :collision-padding="10"
        prioritize-position
        @interact-outside="onInteractOutside"
        @focus-outside="onFocusOutside"
      >
        <div
          class="overflow-hidden rounded-6 bg-surface-elevation-2 shadow-2xl ring-1 ring-black ring-opacity-5"
        >
          <slot />
        </div>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>

<script setup lang="ts">
import { useEventListener } from '@vueuse/core'
import { PopoverAnchor, PopoverContent, PopoverPortal, PopoverRoot } from 'reka-ui'

const {
  open,
  anchor,
  side,
  anchorMoves = false,
} = defineProps<{
  open: boolean
  anchor: Element | null
  side: 'top' | 'right' | 'bottom' | 'left'
  anchorMoves?: boolean
}>()

const emit = defineEmits<{ close: [] }>()

const onFocusOutside = (event: Event) => event.preventDefault()

const onInteractOutside = (event: Event) => {
  const target = event.target instanceof Element ? event.target : null
  if (target && anchor?.contains(target)) event.preventDefault()
}

const onAnchorMouseDown = () => {
  if (!open || !anchorMoves) return
  const onMove = () => {
    window.removeEventListener('mouseup', onUp)
    emit('close')
  }
  const onUp = () => window.removeEventListener('mousemove', onMove)
  window.addEventListener('mousemove', onMove, { once: true })
  window.addEventListener('mouseup', onUp, { once: true })
}

useEventListener(() => anchor, 'mousedown', onAnchorMouseDown)
useEventListener(
  () => anchor,
  'dragstart',
  () => open && anchorMoves && emit('close'),
)
</script>
