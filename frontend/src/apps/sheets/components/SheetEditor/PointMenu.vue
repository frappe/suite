<template>
  <div ref="host" class="sn-ctx-menu" :style="position">
    <Dropdown
      v-if="host"
      v-model:open="open"
      :options="options"
      :portal-to="host"
      :side="side"
      :offset="0"
    >
      <span class="sn-ctx-anchor" aria-hidden="true" />
      <template v-for="name in forwardedSlots()" :key="name" #[name]="slotProps">
        <slot :name="name" v-bind="slotProps" />
      </template>
    </Dropdown>
  </div>
</template>

<script setup lang="ts">
import { Dropdown, type DropdownOptions } from 'frappe-ui'
import { onBeforeUnmount, onMounted, ref, useSlots, useTemplateRef, watch } from 'vue'

const EDGE_GAP = 8
const tallest = `calc(100vh - ${2 * EDGE_GAP}px)`
const UNPLACED = 'translate(0, -200%)'

defineProps<{
  position: { left: string; top?: string; bottom?: string }
  options: DropdownOptions
  side?: 'top' | 'bottom'
}>()
const emit = defineEmits<{ close: [] }>()

const slots = useSlots()
function forwardedSlots() {
  return Object.keys(slots).filter((name) => name === 'group-label' || name.startsWith('item-'))
}

const host = useTemplateRef<HTMLElement>('host')
const open = ref(true)
watch(open, (isOpen) => {
  if (!isOpen) emit('close')
})

function intoView(start: number, end: number, size: number) {
  return Math.max(0, EDGE_GAP - start) - Math.max(0, end - (size - EDGE_GAP))
}

function parentMenuOf(content: HTMLElement) {
  if (!content.id) return null
  for (const trigger of host.value?.querySelectorAll('[aria-controls]') ?? [])
    if (trigger.getAttribute('aria-controls') === content.id)
      return trigger.closest<HTMLElement>('[role="menu"]')
  return null
}

function flipLeftOfParent(content: HTMLElement, box: DOMRect) {
  if (content.dataset.side !== 'right' && content.dataset.snFlipped === undefined) return null
  const parent = parentMenuOf(content)?.getBoundingClientRect()
  if (!parent) return null
  const left = parent.left - (box.left - parent.right) - (box.right - box.left)
  return left < EDGE_GAP ? null : left - box.left
}

function markFlipped(content: HTMLElement, flipped: boolean) {
  if (flipped === (content.dataset.snFlipped !== undefined)) return
  if (flipped) content.dataset.snFlipped = ''
  else delete content.dataset.snFlipped
  content.dataset.side = flipped ? 'left' : 'right'
}

function keepOffEdges() {
  const wrappers = host.value?.querySelectorAll<HTMLElement>('[data-reka-popper-content-wrapper]')
  for (const wrapper of wrappers ?? []) {
    const content = wrapper.firstElementChild
    if (!(content instanceof HTMLElement)) continue
    const box = wrapper.getBoundingClientRect()
    let dx = intoView(box.left, box.right, window.innerWidth)
    const flip = dx < 0 ? flipLeftOfParent(content, box) : null
    if (flip !== null) dx = flip
    markFlipped(content, flip !== null)
    const dy = intoView(box.top, box.bottom, window.innerHeight)
    const placed = wrapper.style.transform !== UNPLACED
    const shift = placed && (dx || dy) ? `${dx}px ${dy}px` : ''
    if (content.style.translate !== shift) content.style.translate = shift
  }
}

function ignoreOtherButtons(event: PointerEvent) {
  if (event.button !== 0) event.preventDefault()
}

const watcher = new MutationObserver(keepOffEdges)
onMounted(() => {
  watcher.observe(host.value!, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['style'],
  })
  window.addEventListener('pointerup', ignoreOtherButtons, true)
})
onBeforeUnmount(() => {
  watcher.disconnect()
  window.removeEventListener('pointerup', ignoreOtherButtons, true)
})
</script>

<style scoped>
.sn-ctx-menu {
  position: fixed;
  z-index: var(--sn-z-menu);
  width: 0;
  height: 0;
}
.sn-ctx-anchor {
  display: block;
  width: 1px;
  height: 1px;
  pointer-events: none;
}
.sn-ctx-menu :deep([data-slot='content']) {
  max-height: v-bind(tallest);
  overflow-y: auto;
}
.sn-ctx-menu :deep([data-slot='group-label']) {
  height: auto;
  padding-top: 4px;
  padding-bottom: 4px;
}
</style>

<style>
body:has(.sn-ctx-menu) {
  pointer-events: auto !important;
}
</style>
