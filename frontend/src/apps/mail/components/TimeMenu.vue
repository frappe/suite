<template>
  <Dialog v-if="!isMobile && !$slots.default" v-model:open="dialogOpen" :title size="xs">
    <CustomTimeForm v-if="formShown" :action :past-message :initial-value @pick="pick" />
    <div v-else class="-mx-3">
      <button
        v-for="choice in listed"
        :key="choice.value"
        class="hover:bg-surface-gray-2 text-ink-gray-8 flex w-full items-center gap-3 rounded-6 px-3 py-2 text-base"
        @click="pick(choice.value)"
      >
        <span class="flex-1 truncate text-left">{{ choice.label }}</span>
        <span class="text-ink-gray-5 shrink-0 text-sm">{{ choice.display }}</span>
      </button>
      <button
        class="hover:bg-surface-gray-2 text-ink-gray-8 flex w-full items-center rounded-6 px-3 py-2 text-base"
        @click="picking = true"
      >
        {{ __('Pick a date and time…') }}
      </button>
    </div>
  </Dialog>
  <template v-else>
    <AdaptiveDropdown v-if="menu" v-model:open="open" :options :title align="end">
      <slot />
    </AdaptiveDropdown>
    <slot v-else />
    <Dialog v-if="!isMobile" v-model:open="picking" :title size="xs">
      <CustomTimeForm :action :past-message :initial-value @pick="pick" />
    </Dialog>
    <BottomSheet v-else v-model:open="picking" :title>
      <div class="px-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <CustomTimeForm :action :past-message :initial-value @pick="pick" />
      </div>
    </BottomSheet>
  </template>
</template>

<script setup lang="ts">
import { BottomSheet, Dialog } from 'frappe-ui'
import { computed, ref, watch } from 'vue'

import CustomTimeForm from '@/apps/mail/components/CustomTimeForm.vue'
import { useScreenSize } from '@/apps/mail/utils/composables'
import type { TimeChoice } from '@/apps/mail/utils/snoozeTimes'
import { timeMenuOptions, type TimeMenuFooter } from '@/apps/mail/utils/timeMenuOptions'
import AdaptiveDropdown from '@/platform/feedback/AdaptiveDropdown.vue'

const {
  choices,
  title,
  action,
  pastMessage,
  initialValue,
  menu = true,
  footer,
  choicesHeading,
} = defineProps<{
  choices: () => TimeChoice[]
  title: string
  action: string
  pastMessage: string
  initialValue?: string
  menu?: boolean
  footer?: TimeMenuFooter
  choicesHeading?: string
}>()

const emit = defineEmits<{
  pick: [value: string]
}>()

const open = defineModel<boolean>('open', { default: false })
const picking = defineModel<boolean>('picking', { default: false })
const { isMobile } = useScreenSize()

const listed = ref<TimeChoice[]>([])
watch(
  open,
  (shown) => {
    if (shown) listed.value = choices()
  },
  { immediate: true },
)
const options = computed(() =>
  timeMenuOptions(
    listed.value,
    (value) => emit('pick', value),
    () => (picking.value = true),
    isMobile.value ? choicesHeading : title,
    footer,
  ),
)

const pick = (value: string) => {
  picking.value = false
  open.value = false
  emit('pick', value)
}

const formShown = ref(false)
watch([open, picking], ([shown, ownTime]) => {
  if (shown || ownTime) formShown.value = ownTime
})
const dialogOpen = computed({
  get: () => open.value || picking.value,
  set: (shown) => {
    if (shown) return
    open.value = false
    picking.value = false
  },
})
</script>
