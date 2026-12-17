<template>
  <div v-if="open" ref="anchorEl" class="sn-sp-anchor" :style="style">
    <PointMenu
      v-if="position"
      class="sn-sp-menu"
      :position="position"
      :options="options"
      @close="onMenuClose"
    >
      <template #item-custom>
        <div class="sn-sp-custom">
          <span>{{ __('Custom') }}</span>
          <TextInput
            ref="customInputRef"
            v-model="customValue"
            size="sm"
            :placeholder="__('e.g. ::')"
            :aria-label="__('Custom separator')"
            class="sn-sp-custom-input"
            @keydown="keepKeysInInput"
          />
        </div>
      </template>
    </PointMenu>
  </div>
</template>

<script setup>
import { Button, TextInput } from 'frappe-ui'
import { computed, h, nextTick, ref, watch } from 'vue'

import { translate as __ } from '@/platform/translation'

import PointMenu from './PointMenu.vue'

const props = defineProps({
  open: { type: Boolean, default: false },
  anchor: { type: Object, default: null },
  selected: { type: String, default: 'auto' },
})
const emit = defineEmits(['choose', 'apply', 'cancel'])

const SEPARATORS = [
  { value: 'auto', label: __('Detect automatically') },
  { value: 'comma', label: __('Comma') },
  { value: 'semicolon', label: __('Semicolon') },
  { value: 'period', label: __('Period') },
  { value: 'space', label: __('Space') },
  { value: 'tab', label: __('Tab') },
]
const MENU_KEYS = ['Escape', 'ArrowUp', 'ArrowDown']

const anchorEl = ref(null)
const position = ref(null)
const customValue = ref('')
const customActive = ref(false)
const customInputRef = ref(null)

function picked(isOn) {
  return isOn ? { selected: true, icon: 'lucide-check' } : { selected: false }
}

function action(label, variant, event) {
  return {
    label,
    slots: {
      item: () => h(Button, { size: 'sm', variant, label }),
    },
    onClick: (e) => {
      e.preventDefault()
      emit(event)
    },
  }
}

const options = computed(() => [
  {
    group: __('Separator'),
    options: [
      ...SEPARATORS.map((o) => ({
        label: o.label,
        ...picked(o.value === props.selected && !customActive.value),
        onClick: (e) => {
          e.preventDefault()
          onChoose(o.value)
        },
      })),
      {
        label: __('Custom'),
        slot: 'custom',
        ...picked(customActive.value),
        onClick: (e) => {
          e.preventDefault()
          customInputRef.value?.focus()
        },
      },
    ],
  },
  {
    group: 'actions',
    hideLabel: true,
    options: [action(__('Cancel'), 'ghost', 'cancel'), action(__('Apply'), 'solid', 'apply')],
  },
])

let _suppressCustomWatch = false
function _clearCustomSilently() {
  _suppressCustomWatch = true
  customValue.value = ''
  queueMicrotask(() => {
    _suppressCustomWatch = false
  })
}

watch(
  () => props.open,
  (v) => {
    if (v) return
    _clearCustomSilently()
    customActive.value = false
  },
)

watch(
  () => [props.open, props.anchor],
  async ([isOpen, anchor]) => {
    position.value = null
    if (!isOpen || !anchor) return
    await nextTick()
    const box = anchorEl.value?.getBoundingClientRect()
    if (box) position.value = { left: `${box.left}px`, top: `${box.top}px` }
  },
  { immediate: true },
)

function onChoose(value) {
  customActive.value = false
  _clearCustomSilently()
  emit('choose', value)
}

function onMenuClose() {
  if (props.open) emit('cancel')
}

function keepKeysInInput(event) {
  if (!MENU_KEYS.includes(event.key)) event.stopPropagation()
}

watch(customValue, (v) => {
  if (_suppressCustomWatch) return
  if (!v) {
    customActive.value = false
    emit('choose', 'auto')
    return
  }
  customActive.value = true
  emit('choose', { kind: 'custom', value: v })
})

const style = computed(() => {
  if (!props.anchor) return { display: 'none' }
  return { left: `${props.anchor.x + 4}px`, top: `${props.anchor.y + 4}px` }
})
</script>

<style scoped>
.sn-sp-anchor {
  position: absolute;
  width: 0;
  height: 0;
}
.sn-sp-menu :deep([data-slot='content']) {
  min-width: 232px;
}
.sn-sp-menu :deep([data-slot='group']:last-child) {
  flex-direction: row;
  justify-content: flex-end;
  gap: 6px;
}
.sn-sp-custom {
  display: flex;
  align-items: center;
  gap: 8px;
}
.sn-sp-custom-input {
  flex: 1;
  min-width: 0;
  max-width: 130px;
  margin-left: auto;
}
</style>
