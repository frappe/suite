<template>
  <PopoverRoot :open="open" @update:open="(value) => !value && emit('close')">
    <PopoverAnchor :reference="anchor ?? undefined" class="hidden" />
    <PopoverPortal>
      <PopoverContent
        class="z-50"
        :class="dragged && 'pointer-events-none'"
        :side="side"
        align="center"
        :side-offset="4"
        :collision-padding="10"
        prioritize-position
        @interact-outside="onInteractOutside"
        @pointer-down-outside="onPointerDownOutside"
        @focus-outside="onFocusOutside"
      >
        <div
          ref="surface"
          class="overflow-hidden rounded-6 bg-surface-elevation-2 shadow-2xl ring-1 ring-black ring-opacity-5 motion-safe:transition-opacity motion-safe:duration-150"
          :class="dragged && 'opacity-0'"
        >
          <slot />
        </div>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>

<script setup lang="ts">
import { useEventListener, useTimeoutFn } from '@vueuse/core'
import { PopoverAnchor, PopoverContent, PopoverPortal, PopoverRoot } from 'reka-ui'
import { ref, useTemplateRef, watch } from 'vue'

const {
  open,
  anchor,
  side,
  anchorMoves = false,
  glides = false,
} = defineProps<{
  open: boolean
  anchor: Element | null
  side: 'top' | 'right' | 'bottom' | 'left'
  anchorMoves?: boolean
  glides?: boolean
}>()

const emit = defineEmits<{ close: []; outside: [] }>()

const GLIDE = 'transform 500ms cubic-bezier(0.23, 1, 0.32, 1)'
const DRAG_SLOP = 4
const SETTLE_MS = 200
const surface = useTemplateRef('surface')
const glide = (on: boolean) => {
  const still = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const wrapper = surface.value?.closest<HTMLElement>('[data-reka-popper-content-wrapper]')
  if (wrapper) wrapper.style.transition = on && still ? GLIDE : 'none'
}
const placed = useTimeoutFn(() => glide(true), 250, { immediate: false })
watch(
  () => open && glides,
  (gliding) => (gliding ? placed.start() : placed.stop()),
  { immediate: true },
)

const dragged = ref(false)
const dropped = useTimeoutFn(() => (dragged.value = false), SETTLE_MS, { immediate: false })
watch(dragged, (hidden) => glide(!hidden))
watch(
  () => open,
  () => (dragged.value = false),
)

const onFocusOutside = (event: Event) => event.preventDefault()

const onInteractOutside = (event: Event) => {
  const target = event.target instanceof Element ? event.target : null
  if (target && anchor?.contains(target)) event.preventDefault()
}

const onPointerDownOutside = (event: Event) => {
  const target = event.target instanceof Element ? event.target : null
  if (!target || !anchor?.contains(target)) emit('outside')
}

const hideWhileDragged = (down: MouseEvent) => {
  const onMove = (move: MouseEvent) => {
    if (Math.hypot(move.clientX - down.clientX, move.clientY - down.clientY) < DRAG_SLOP) return
    dropped.stop()
    dragged.value = true
  }
  const onUp = () => {
    window.removeEventListener('mousemove', onMove)
    if (dragged.value) dropped.start()
  }
  window.addEventListener('mousemove', onMove)
  window.addEventListener('mouseup', onUp, { once: true })
}

const onAnchorMouseDown = (down: MouseEvent) => {
  if (!open) return
  if (glides) return hideWhileDragged(down)
  if (!anchorMoves) return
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
