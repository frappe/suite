<template>
  <div ref="panelRef" class="fr-panel">
    <div class="fr-header">
      <span class="fr-title">{{ canReplace ? __('Find & Replace') : __('Find') }}</span>
      <Button
        variant="ghost"
        size="sm"
        icon="lucide-x"
        :aria-label="canReplace ? __('Close find and replace') : __('Close find')"
        @click="emit('close')"
      />
    </div>
    <FormControl
      v-model="findQuery"
      type="text"
      size="sm"
      :placeholder="__('Find')"
      autocomplete="off"
      @keydown.enter="findNext"
      @keydown.escape="emit('close')"
    />
    <FormControl
      v-if="canReplace"
      v-model="replaceQuery"
      type="text"
      size="sm"
      :placeholder="__('Replace with')"
      autocomplete="off"
    />
    <div class="fr-actions">
      <Button
        class="fr-grow"
        variant="solid"
        size="sm"
        :label="__('Find next')"
        @click="findNext"
      />
      <Button
        v-if="canReplace"
        class="fr-grow"
        variant="outline"
        size="sm"
        :label="__('Replace')"
        @click="replaceCurrent"
      />
      <Button
        v-if="canReplace"
        class="fr-grow"
        variant="outline"
        size="sm"
        :label="__('Replace all')"
        @click="replaceAll"
      />
    </div>
    <div v-if="status" class="fr-status">{{ status }}</div>
  </div>
</template>

<script setup>
import { Button, FormControl } from 'frappe-ui'
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import { translate as __ } from '@/platform/translation'

import { cellId } from '../../utils/cells'

const props = defineProps({
  sheet: { type: String, required: true },
  find: { type: Function, required: true },
  read: { type: Function, required: true },
  write: { type: Function, required: true },
  isProtected: { type: Function, default: null },
  canReplace: { type: Boolean, default: true },
  refused: { type: Object, default: null },
})
const emit = defineEmits(['close', 'navigateTo'])

const findQuery = ref('')
const replaceQuery = ref('')
const matches = ref([])
const matchIndex = ref(-1)
const status = ref('')
const panelRef = ref(null)

function focusInput() {
  const doFocus = () => {
    const input = panelRef.value?.querySelector('input')
    if (input && typeof input.focus === 'function') {
      input.focus()
      if (typeof input.select === 'function') {
        input.select()
      }
    }
  }
  nextTick(doFocus)
  setTimeout(doFocus, 0)
  setTimeout(doFocus, 50)
}

onMounted(() => {
  focusInput()
})

defineExpose({
  focusInput,
})

let _search = 0
onBeforeUnmount(() => _search++)

let _lastReplace = null
const NOT_SAVED = () => __("The replacements weren't saved")

watch(
  () => props.refused,
  (refused) => {
    const replaced = _lastReplace
    if (!refused || !replaced) return
    const isHit = refused.cells.some(
      ({ sheet, row, col }) => sheet === replaced.sheet && replaced.ids.has(cellId(row, col)),
    )
    if (!isHit) return
    replaced.isRefused = true
    if (replaced.shown !== null && status.value === replaced.shown) status.value = NOT_SAVED()
  },
)

async function _buildMatches() {
  const q = findQuery.value
  const sheet = props.sheet
  const mine = ++_search
  const found = q ? await props.find(q, sheet) : []
  if (mine !== _search) return false
  matches.value = found
  matchIndex.value = found.length ? 0 : -1
  status.value = !q ? '' : found.length ? `1 of ${found.length}` : 'No matches'
  return true
}

watch(
  [findQuery, () => props.sheet],
  async () => {
    matches.value = []
    matchIndex.value = -1
    status.value = ''
    if ((await _buildMatches()) && matches.value.length) emit('navigateTo', matches.value[0].id)
  },
  { flush: 'sync' },
)

async function findNext() {
  if (!matches.value.length) {
    if (!(await _buildMatches())) return
    if (!matches.value.length) return
  }
  matchIndex.value = (matchIndex.value + 1) % matches.value.length
  status.value = `${matchIndex.value + 1} of ${matches.value.length}`
  emit('navigateTo', matches.value[matchIndex.value].id)
}

function _replaced(input) {
  const pattern = new RegExp(findQuery.value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
  return input.replace(pattern, () => replaceQuery.value)
}

async function replaceCurrent() {
  const m = matches.value[matchIndex.value]
  if (!m) return
  const sheet = props.sheet
  const mine = _search
  const inputs = await props.read([m.id], sheet)
  if (mine !== _search || sheet !== props.sheet) return
  const input = inputs[m.id] ?? ''
  if (!input.toLowerCase().includes(findQuery.value.toLowerCase())) {
    await _buildMatches()
    return
  }
  if (props.isProtected?.(m.id)) {
    status.value = 'Cell is protected'
    return
  }
  await props.write({ [m.id]: input }, { [m.id]: _replaced(input) }, sheet)
  await _buildMatches()
}

async function replaceAll() {
  const q = findQuery.value
  if (!q) return
  const sheet = props.sheet
  const mine = ++_search
  const found = await props.find(q, sheet, { all: true })
  if (mine !== _search) return
  const inputs = await props.read(
    found.map((m) => m.id),
    sheet,
  )
  if (mine !== _search || sheet !== props.sheet) return
  const before = {}
  const after = {}
  let skipped = 0
  for (const m of found) {
    const input = inputs[m.id] ?? ''
    if (!input.toLowerCase().includes(findQuery.value.toLowerCase())) continue
    if (props.isProtected?.(m.id)) {
      skipped++
      continue
    }
    before[m.id] = input
    after[m.id] = _replaced(input)
  }
  const count = Object.keys(after).length
  const replaced = { sheet, ids: new Set(Object.keys(after)), isRefused: false, shown: null }
  _lastReplace = count ? replaced : null
  if (count) await props.write(before, after, sheet)
  if (!(await _buildMatches())) return
  if (replaced.isRefused) {
    status.value = NOT_SAVED()
    return
  }
  status.value = skipped
    ? `Replaced ${count} cell(s), skipped ${skipped} protected`
    : `Replaced ${count} cell(s)`
  replaced.shown = status.value
}
</script>

<style scoped>
.fr-panel {
  @apply rounded-5 shadow-2xl;
  position: fixed;
  top: 60px;
  right: 16px;
  z-index: 200;
  background: var(--surface-elevation-2);
  border: 1px solid var(--outline-elevation-2);
  padding: 12px;
  width: 280px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.fr-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.fr-title {
  @apply text-sm;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--ink-gray-9);
}
.fr-actions {
  display: flex;
  gap: 4px;
  padding-top: 2px;
}
.fr-grow {
  flex: 1;
}
.fr-status {
  @apply text-2xs;
  letter-spacing: 0.02em;
  color: var(--ink-gray-5);
  text-align: center;
  padding-top: 2px;
}
</style>
