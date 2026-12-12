<template>
  <!--
    The sheet draws its title in the drag handle, so with an icon the title moves
    into the body, under the icon.
  -->
  <BottomSheet
    v-if="isMobile"
    :open="isOpen"
    :title="$slots.icon ? undefined : title"
    :dismissible
    @update:open="setOpen"
    @after-leave="emit('after-leave')"
  >
    <div class="px-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
      <template v-if="$slots.icon">
        <div class="mx-auto mt-2 size-12 *:size-full"><slot name="icon" /></div>
        <DialogTitle class="text-3xl-semibold text-ink-gray-9 px-2 pt-4 pb-3 text-center">
          {{ title }}
        </DialogTitle>
      </template>
      <slot :close>
        <p v-if="message" class="text-p-base text-ink-gray-7 px-2 pb-2 text-center">
          {{ message }}
        </p>
      </slot>
      <div v-if="actions?.length || $slots.actions" class="mt-6 flex flex-col gap-2">
        <slot name="actions" :close :actions="shownActions">
          <Button
            v-for="action in shownActions"
            :key="action.label"
            v-bind="action"
            size="lg"
            class="w-full"
            @click="run(action)"
          />
          <Button
            v-if="isQuestion"
            size="lg"
            class="w-full"
            :label="__('Cancel')"
            @click="run({ label: __('Cancel') })"
          />
        </slot>
      </div>
    </div>
  </BottomSheet>
  <Dialog
    v-else
    v-bind="dialogProps"
    :open="isOpen"
    @update:open="setOpen"
    @after-leave="emit('after-leave')"
  >
    <template v-for="name in dialogSlots()" #[name]="scope">
      <slot :name v-bind="scope ?? {}" />
    </template>
    <template v-if="$slots.icon && !$slots.title" #title>
      <div class="flex items-center gap-2">
        <div class="size-7 shrink-0 *:size-full"><slot name="icon" /></div>
        <h3 class="text-2xl-semibold text-ink-gray-8 leading-6">{{ title }}</h3>
      </div>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { BottomSheet, Button, Dialog, type DialogAction, type DialogProps } from 'frappe-ui'
import { DialogTitle } from 'reka-ui'
import { computed, reactive, useSlots } from 'vue'

import { useScreenSize } from '@/composables/useScreenSize'
import { translate as __ } from '@/platform/translation'

const props = withDefaults(defineProps<DialogProps>(), {
  open: undefined,
  modelValue: undefined,
  dismissible: true,
  showCloseButton: true,
})
const emit = defineEmits<{
  'update:open': [value: boolean]
  'update:modelValue': [value: boolean]
  close: []
  'after-leave': []
}>()
const slots = useSlots()
// `icon` is ours: frappe-ui's Dialog badges its own icon, so a logo goes beside the title instead.
const dialogSlots = () => Object.keys(slots).filter((name) => name !== 'icon')

const { isMobile } = useScreenSize()

const isOpen = computed(() => (props.open !== undefined ? props.open : !!props.modelValue))
function setOpen(value: boolean) {
  emit('update:open', value)
  emit('update:modelValue', value)
  if (!value) emit('close')
}
function close() {
  setOpen(false)
}

const dialogProps = computed(() => {
  const { open: _open, modelValue: _modelValue, ...rest } = props
  return rest
})

const pending = reactive(new Set<string>())
const shownActions = computed(() =>
  (props.actions ?? []).flatMap((action) => {
    if (isQuestion.value && action.label === __('Cancel')) return []

    const { onClick: _onClick, ...button } = action
    return [
      {
        ...button,
        label: action.label ?? '',
        loading: action.loading || pending.has(action.label ?? ''),
      },
    ]
  }),
)
async function run(shown: { label: string }) {
  const action = props.actions?.find((each: DialogAction) => (each.label ?? '') === shown.label)
  if (!action?.onClick) return close()
  pending.add(shown.label)
  try {
    await action.onClick({ close })
  } finally {
    pending.delete(shown.label)
  }
}

const isQuestion = computed(() => !slots.default && !!props.actions?.length)
</script>
