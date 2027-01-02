<template>
  <EditorContent
    v-if="showEditor"
    :editor="activeEditor ?? undefined"
    class="tableElement"
    :data-resizable-columns="canResizeColumns || null"
    :style="elementStyles"
    @mousedown="handleMouseDown"
    @dblclick="handleDoubleClick"
  />
  <div
    v-else
    class="tableElement select-none"
    :style="elementStyles"
    @dblclick="handleDoubleClick"
    v-html="sanitizedContent"
  ></div>
</template>

<script setup lang="ts">
import { EditorContent } from '@tiptap/vue-3'
import { computed, inject, ref, watch, type CSSProperties, type Ref } from 'vue'

import { useTextEditor } from '@/apps/slides/composables/useTextEditor'
import {
  activeElement,
  activeElementIds,
  focusElementId,
  setEditableState,
} from '@/apps/slides/stores/element'
import { interactionOffset } from '@/apps/slides/stores/interaction'
import {
  askLivePush,
  boundElementId,
  isLive,
  wasLastTextChangeHere,
} from '@/apps/slides/stores/liveDeck'
import type { SlideElementData } from '@/apps/slides/types'
import {
  getDefaultBandColor,
  getDefaultGridColor,
  isBackgroundColorDark,
} from '@/apps/slides/utils/color'
import { isResizingColumn } from '@/apps/slides/utils/columnResizing'
import { selectionColor } from '@/apps/slides/utils/constants'
import { sanitizeSlideHTML } from '@/apps/slides/utils/sanitizeSlideHTML'
import {
  frameResizeAttribute,
  getTableWidth,
  restoreColumnWidths,
  stretchColumnsToFrame,
} from '@/apps/slides/utils/tableWidths'

const { activeEditor } = useTextEditor()

const props = withDefaults(
  defineProps<{
    mode?: string
  }>(),
  {
    mode: 'editor',
  },
)

const inReadonlyMode = inject<Ref<boolean>>('inReadonlyMode', ref(false))
const inSlideShowMode = inject<Ref<boolean>>('inSlideShowMode', ref(false))

const element = defineModel<SlideElementData>('element', {
  required: true,
})

const showEditor = computed(
  () => props.mode == 'editor' && activeElement.value?.id == element.value.id,
)

const isEditable = computed(() => focusElementId.value == element.value.id)

const canResizeColumns = computed(() => !inReadonlyMode.value && !element.value.locked)

const headerTint = computed(() =>
  isBackgroundColorDark(element.value.color || '#000000') ? '5%' : '14%',
)

const elementStyles = computed<CSSProperties>(() => ({
  color: element.value.color,
  opacity: (element.value.opacity ?? 100) / 100,
  transform: `scale(${element.value.invertX || 1}, ${element.value.invertY || 1})`,
  cursor: isEditable.value ? 'text' : '',
  userSelect: isEditable.value ? 'text' : 'none',
  '--table-header-tint': headerTint.value,
  '--table-grid-color': element.value.gridColor || getDefaultGridColor(element.value.color),
  '--table-grid-width': `${element.value.gridWidth ?? 1}px`,
  '--table-band-color': element.value.bandedRows
    ? element.value.bandColor || getDefaultBandColor(element.value.color)
    : 'transparent',
  '--table-resize-color': `${selectionColor}80`,
}))

const sanitizedContent = computed(() =>
  sanitizeSlideHTML(typeof element.value.content === 'string' ? element.value.content : ''),
)

watch(
  () => element.value.content,
  (content) => {
    if (props.mode !== 'editor') return

    const width = getTableWidth(typeof content === 'string' ? content : '')
    if (!width || width === element.value.width) return
    if (isLive() && !(boundElementId() === element.value.id && wasLastTextChangeHere())) return

    element.value.width = width
    askLivePush()
  },
)

const getTable = () => activeEditor.value?.view.dom.querySelector<HTMLTableElement>('table')

const handleMouseDown = (e: MouseEvent) => {
  if (inReadonlyMode.value) return
  if (!isEditable.value && !isResizingColumn(activeEditor.value?.view)) return

  e.stopPropagation()

  const table = getTable()
  if (!table) return

  const followTableWidth = () => {
    const width = parseFloat(table.style.width)
    if (width && width !== element.value.width) element.value.width = width
  }

  window.addEventListener('mousemove', followTableWidth)
  window.addEventListener(
    'mouseup',
    () => window.removeEventListener('mousemove', followTableWidth),
    { once: true },
  )
}

watch(
  () => interactionOffset.width,
  (offset) => {
    if (!showEditor.value) return

    const table = getTable()
    if (!table) return

    if (offset) {
      table.setAttribute(frameResizeAttribute, '')
      stretchColumnsToFrame(table)
    } else {
      table.removeAttribute(frameResizeAttribute)
      restoreColumnWidths(table)
    }
  },
)

const handleDoubleClick = (e: MouseEvent) => {
  e.stopPropagation()
  if (inSlideShowMode.value || isEditable.value || inReadonlyMode.value || element.value.locked)
    return

  activeElementIds.value = [element.value.id]
  focusElementId.value = element.value.id

  if (activeElement.value?.id == element.value.id && activeEditor.value) {
    setEditableState()
  }
}
</script>

<style>
.tableElement,
.tableElement .ProseMirror {
  font-family: Inter;
  font-size: 18px;
}

.tableElement table {
  border-collapse: collapse;
  table-layout: fixed;
}

.tableElement table td,
.tableElement table th {
  border: var(--table-grid-width, 1px) solid var(--table-grid-color, currentColor);
  padding: 6px 8px;
  vertical-align: top;
  overflow-wrap: break-word;
  background-color: transparent;
  position: relative;
}

.tableElement .column-resize-handle {
  position: absolute;
  right: -1px;
  top: 0;
  bottom: 0;
  width: 2px;
  z-index: 20;
  background-color: var(--table-resize-color);
  pointer-events: none;
}

.tableElement .selectedCell::after {
  content: '';
  position: absolute;
  inset: 0;
  background-color: color-mix(in srgb, var(--table-resize-color) 30%, transparent);
  pointer-events: none;
}

.tableElement .ProseMirror.resize-cursor {
  cursor: col-resize;
}

.tableElement table th {
  font-weight: 600;
  background-color: color-mix(in srgb, currentColor var(--table-header-tint, 5%), transparent);
}

.tableElement table tr:nth-child(even) td {
  background-color: var(--table-band-color);
}

.tableElement p {
  line-height: 1.5;
}

.tableElement p:empty::before {
  content: '';
  display: inline-block;
}
</style>
