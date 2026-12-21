<template>
  <div class="sn-bottom">
    <div v-if="!readOnly" class="sn-tab-add-wrap">
      <Button
        :aria-label="__('Add sheet')"
        variant="ghost"
        size="sm"
        icon="lucide-plus"
        class="sn-tab-add"
        :tooltip="__('Add sheet')"
        @click="emit('add-sheet')"
      />
    </div>
    <div
      class="sn-tabs-track"
      @dragover.prevent
      @drop.prevent="tabDragOver && emit('tab-drop', $event, tabDragOver)"
    >
      <Tabs :key="orderVersion" :model-value="currentSheet">
        <TabList variant="ghost" size="sm">
          <template v-for="name in sheetNames" :key="name">
            <span
              v-if="tabDragOver === name && tabDragName !== name"
              class="sn-tab-drop-mark"
              aria-hidden="true"
            />
            <span
              class="sn-tab-cell"
              :class="{
                'sn-tab-cell--dragged': tabDragName === name,
                'sn-tab-cell--pivot': isPivotSheet(name),
              }"
              :data-sheet-tab="name"
              :draggable="!readOnly && !isRenaming(name)"
              @dragstart="emit('drag-start', $event, name)"
              @dragend="emit('drag-end')"
              @dragover.prevent="emit('drag-over', $event, name)"
              @drop.prevent.stop="emit('tab-drop', $event, name)"
            >
              <TabTrigger
                :value="name"
                :label="isRenaming(name) ? renamedLabel : name"
                :icon-left="isPivotSheet(name) ? 'lucide-layout' : undefined"
                class="sn-tab-trigger"
                :class="{ 'sn-tab-trigger--renaming': isRenaming(name) }"
                :aria-description="peersHint(name)"
                @mousedown="emit('tab-mousedown', $event, name)"
                @click="name !== currentSheet && emit('tab-click', name, $event)"
                @dblclick="!readOnly && startRenaming(name)"
                @contextmenu.prevent="emit('tab-menu', $event, name)"
              >
                <template v-if="peersBySubSheet.get(name)?.length" #suffix>
                  <span class="sn-tab-peers" aria-hidden="true">
                    <Tooltip
                      v-for="p in peersBySubSheet.get(name)!.slice(0, 3)"
                      :key="p.user"
                      :text="p.full_name"
                    >
                      <span
                        class="sn-tab-peer-dot sn-peer"
                        :style="colourStyle(p.colour)"
                        @click.stop="emit('peer-click', p.user)"
                      />
                    </Tooltip>
                    <Tooltip
                      v-if="peersBySubSheet.get(name)!.length > 3"
                      :text="__('{0} more', [String(peersBySubSheet.get(name)!.length - 3)])"
                    >
                      <span class="sn-tab-peer-more"
                        >+{{ peersBySubSheet.get(name)!.length - 3 }}</span
                      >
                    </Tooltip>
                  </span>
                </template>
              </TabTrigger>
              <span
                v-if="tabColor(name)"
                class="sn-tab-colour"
                :style="{ backgroundColor: tabColor(name) }"
                aria-hidden="true"
              />
              <input
                v-if="isRenaming(name)"
                v-model="renamedLabel"
                v-on-outside-click="leaveRename"
                v-select-on-mount
                class="sn-tab-name-field"
                :class="{ 'sn-tab-name-field--rejected': renameRejected }"
                :aria-label="__('Sheet name')"
                :aria-invalid="renameRejected"
                @input="renameRejected = false"
                @keydown.enter="submitRename"
                @keydown.esc="stopRenaming(true)"
              />
            </span>
          </template>
        </TabList>
      </Tabs>
    </div>

    <div v-if="selectionStats" class="sn-stats">
      <span v-if="selectionStats.count > 0">{{ __('Count:') }} {{ selectionStats.count }}</span>
      <span v-if="selectionStats.sum !== null"
        >{{ __('Sum:') }} {{ formatStat(selectionStats.sum) }}</span
      >
      <span v-if="selectionStats.avg !== null"
        >{{ __('Avg:') }} {{ formatStat(selectionStats.avg) }}</span
      >
    </div>
  </div>
</template>

<script setup lang="ts">
import { Button, TabList, Tabs, TabTrigger, toast, Tooltip, vOnOutsideClick } from 'frappe-ui'
import { nextTick, ref, watch } from 'vue'

import { colourStyle, type PeerColour } from '@/platform/collab/colours'
import { translate as __ } from '@/platform/translation'

type Peer = { user: string; full_name: string; colour: PeerColour }
type SelectionStats = { count: number; sum: number | null; avg: number | null }

const props = defineProps<{
  readOnly: boolean
  sheetNames: string[]
  currentSheet: string
  isPivotSheet: (name: string) => boolean
  tabDragOver: string | null
  tabDragName: string | null
  peersBySubSheet: Map<string, Peer[]>
  selectionStats: SelectionStats | null
  tabColor: (name: string) => string | undefined
  renameSheet: (from: string, to: string) => boolean
}>()
const emit = defineEmits<{
  'add-sheet': []
  'drag-start': [e: DragEvent, name: string]
  'drag-end': []
  'drag-over': [e: DragEvent, name: string]
  'tab-drop': [e: DragEvent, name: string]
  'tab-mousedown': [e: MouseEvent, name: string]
  'tab-click': [name: string, e: MouseEvent]
  'rename-end': []
  'tab-menu': [e: MouseEvent, name: string]
  'peer-click': [user: string]
}>()

function peersHint(name: string) {
  const peers = props.peersBySubSheet.get(name)
  if (!peers?.length) return undefined
  return __('Here: {0}. Open the tab menu to go to them.', [
    peers.map((p) => p.full_name).join(', '),
  ])
}

const orderVersion = ref(0)
watch(
  () => props.sheetNames,
  (next, prev) => {
    const reordered =
      next.length === prev.length &&
      next.every((name) => prev.includes(name)) &&
      next.some((name, i) => name !== prev[i])
    if (reordered) orderVersion.value++
  },
)

const renamingName = ref<string | null>(null)
const renamedLabel = ref('')
const renameRejected = ref(false)
const isRenameReady = ref(false)

function isRenaming(name: string) {
  return renamingName.value === name && isRenameReady.value
}

const vSelectOnMount = {
  mounted(input: HTMLInputElement) {
    input.focus()
    input.select()
  },
}

async function startRenaming(name: string) {
  if (props.readOnly) return
  renamingName.value = name
  renamedLabel.value = name
  renameRejected.value = false
  await nextTick()
  setTimeout(() => (isRenameReady.value = true), 50)
}

function stopRenaming(refocus: boolean) {
  renamingName.value = null
  renamedLabel.value = ''
  isRenameReady.value = false
  renameRejected.value = false
  if (refocus) emit('rename-end')
}

function applyRename() {
  const from = renamingName.value
  const to = renamedLabel.value.trim()
  return !from || !to || to === from || props.renameSheet(from, to)
}

function submitRename() {
  if (applyRename()) {
    stopRenaming(true)
    return
  }
  renameRejected.value = true
  toast.error(__('A sheet with this name already exists'))
}

function leaveRename() {
  if (!renamingName.value) return
  if (!applyRename() && !renameRejected.value)
    toast.error(__('A sheet with this name already exists'))
  stopRenaming(false)
}

watch(() => props.currentSheet, leaveRename)

defineExpose({ startRenaming })

function formatStat(n: number) {
  return Number.isInteger(n) ? n.toLocaleString() : parseFloat(n.toFixed(4)).toLocaleString()
}
</script>

<style scoped>
.sn-bottom {
  display: flex;
  align-items: stretch;
  @apply h-9;
  @apply border-t border-t-outline-gray-1;
  background: var(--surface-base);
  flex-shrink: 0;
  overflow: hidden;
}

.sn-tabs-track {
  display: flex;
  align-items: center;
  flex: 1;
  min-width: 0;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
  @apply py-0 px-1.5;
}
.sn-tabs-track::-webkit-scrollbar {
  display: none;
}

.sn-tab-cell {
  display: grid;
  flex-shrink: 0;
  @apply min-w-10;
  @apply max-w-60;
}
.sn-tab-cell > * {
  grid-area: 1 / 1;
}
.sn-tab-cell--dragged {
  opacity: 0.4;
}
.sn-tab-trigger {
  min-width: 0;
  max-width: 100%;
}
.sn-tab-trigger > :deep(*) {
  max-width: 100%;
}
.sn-tab-colour {
  @apply rounded-1;
  align-self: end;
  height: 3px;
  @apply my-0 mx-1.5;
  pointer-events: none;
}
.sn-tab-trigger--renaming {
  opacity: 0;
}
.sn-tab-trigger--renaming :deep(span) {
  white-space: pre;
}

.sn-tab-name-field,
.sn-tab-name-field:focus {
  @apply w-0 min-w-full rounded-4 border-0 bg-transparent px-2 py-0 text-base leading-tighter text-ink-gray-8 shadow-none outline-none ring-1 ring-inset ring-outline-gray-3;
}
.sn-tab-name-field--rejected,
.sn-tab-name-field--rejected:focus {
  @apply ring-outline-red-3;
}
.sn-tab-cell--pivot .sn-tab-name-field {
  @apply pl-8;
}

.sn-tab-peers {
  display: inline-flex;
  align-items: center;
  @apply gap-0.5;
}
.sn-tab-peer-dot {
  @apply rounded-full;
  display: inline-block;
  width: 7px;
  height: 7px;
  background: var(--rc-tint);
  box-shadow: inset 0 0 0 1px var(--rc-ink);
  cursor: pointer;
}
.sn-tab-peer-more {
  @apply text-2xs;
  font-weight: 600;
  color: var(--ink-gray-7);
  @apply ml-0.5;
  line-height: 1;
}

.sn-tab-add-wrap {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  align-self: center;
  @apply ml-2;
}
.sn-tab-add :deep(svg) {
  display: block;
  position: relative;
  @apply top-px;
}

.sn-tab-drop-mark {
  flex-shrink: 0;
  @apply w-0.5;
  @apply h-4;
  margin: 0 -3px;
  background: var(--ink-gray-9);
}

.sn-stats {
  @apply text-2xs;
  display: flex;
  align-items: center;
  @apply gap-3.5;
  @apply py-0 px-3.5;
  color: var(--ink-gray-6);
  flex-shrink: 0;
  white-space: nowrap;
  @apply border-l border-l-outline-gray-2;
  height: 100%;
}
</style>
