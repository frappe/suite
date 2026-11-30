<template>
  <AdaptiveDropdown v-if="options.length" :options="options" align="end">
    <Button
      variant="ghost"
      class="touch-target"
      :tooltip="isMobile ? undefined : __('More')"
      :aria-label="__('More')"
    >
      <template #icon>
        <span class="lucide-ellipsis icon" aria-hidden="true" />
      </template>
    </Button>
  </AdaptiveDropdown>
  <AdaptiveDropdown
    v-if="categoryChoice"
    v-model:open="choosing"
    :options="categorySwitches"
    :title="__('Tabs')"
  />
</template>

<script setup lang="ts">
import { Button } from 'frappe-ui'
import { computed, ref } from 'vue'

import {
  useClearList,
  type ClearScope,
  type ClearTarget,
} from '@/apps/mail/composables/useClearList'
import { useTabChoiceMenu } from '@/apps/mail/composables/useInboxTabs'
import { useScreenSize } from '@/apps/mail/utils/composables'
import AdaptiveDropdown from '@/platform/feedback/AdaptiveDropdown.vue'

const {
  scope,
  target,
  inbox = false,
  empty = false,
  emptyFolder,
} = defineProps<{
  scope?: ClearScope
  target: ClearTarget
  inbox?: boolean
  empty?: boolean
  emptyFolder?: string
}>()
const emit = defineEmits<{ emptyFolder: [] }>()

const { menuFor } = useClearList(() => target)
const { isMobile } = useScreenSize()
const { offered, split, categoriesSwitch, categorySwitches } = useTabChoiceMenu()
const choosing = ref(false)

const categoryChoice = computed(() => inbox && isMobile.value && offered.value)

const options = computed(() => {
  const clearing = [
    ...(scope && !empty ? menuFor(scope) : []),
    ...(emptyFolder
      ? [
          {
            group: '',
            options: [
              {
                label: emptyFolder,
                icon: 'lucide-trash-2',
                theme: 'red' as const,
                onClick: () => emit('emptyFolder'),
              },
            ],
          },
        ]
      : []),
  ]
  if (!categoryChoice.value) return clearing
  return [
    ...clearing,
    {
      group: '',
      options: [
        categoriesSwitch.value,
        ...(split.value
          ? [
              {
                label: __('Tabs'),
                icon: 'lucide-panel-top',
                drillsIn: true,
                onClick: (): void => void (choosing.value = true),
              },
            ]
          : []),
      ],
    },
  ]
})
</script>
