<template>
  <Section :label="__('Playback')">
    <PropertyRow :label="__('Advance')">
      <Select
        :model-value="advanceMode"
        variant="ghost"
        :options="advanceOptions"
        class="-me-1"
        @update:model-value="setAdvance"
      >
        <template #trigger="{ selectedOption }">
          <span :class="selectValueClasses">{{ selectedOption?.label }}</span>
          <span :class="chevronClasses" />
        </template>
      </Select>
    </PropertyRow>

    <NumberControl
      v-if="advancesAutomatically"
      :model-value="advanceSeconds(currentSlide.advanceAfter)"
      :label="waitsForVideo ? __('Delay after video') : __('Delay')"
      suffix="s"
      :min="1"
      :max="3600"
      :max-digits="4"
      @update:model-value="delay.set"
      @change-start="delay.begin"
      @change-end="delay.commit"
    />

    <Button class="w-full" :label="__('Apply playback to all slides')" @click="applyToAllSlides">
      <template #prefix>
        <lucide-check-check class="size-3.5 stroke-[1.5]" />
      </template>
    </Button>
  </Section>
</template>

<script setup>
import LucideCheckCheck from '~icons/lucide/check-check'
import { Button, Select, toast } from 'frappe-ui'
import { computed } from 'vue'

import NumberControl from '@/apps/slides/components/controls/NumberControl.vue'
import PropertyRow from '@/apps/slides/components/controls/PropertyRow.vue'
import Section from '@/apps/slides/components/controls/Section.vue'
import { pushSlideCommands, useSlideProperty } from '@/apps/slides/composables/editProperty'
import { editSlideCommand } from '@/apps/slides/stores/commands'
import { currentSlide, slides } from '@/apps/slides/stores/slide'
import { advanceSeconds } from '@/apps/slides/utils/advanceAfter'
import { chevronClasses, selectValueClasses } from '@/apps/slides/utils/constants'
import { translate as __ } from '@/platform/translation'

const DEFAULT_DELAY = 5

const advanceOptions = [
  { label: 'On click', value: 'on click' },
  { label: 'After delay', value: 'after delay' },
]

const delay = useSlideProperty('advanceAfter')

const advancesAutomatically = computed(
  () => advanceSeconds(currentSlide.value.advanceAfter) !== null,
)

const advanceMode = computed(() => (advancesAutomatically.value ? 'after delay' : 'on click'))

const waitsForVideo = computed(() =>
  currentSlide.value.elements.some((element) => element.type === 'video' && !element.loop),
)

const setAdvance = (option) => {
  const automatically = option == 'after delay'
  if (automatically === advancesAutomatically.value) return
  delay.begin()
  delay.set(automatically ? DEFAULT_DELAY : null)
  delay.commit()
}

const applyToAllSlides = () => {
  const sourceSlide = currentSlide.value
  const commands = slides.value
    .filter((slide) => slide.advanceAfter != sourceSlide.advanceAfter)
    .map((slide) =>
      editSlideCommand({
        slideId: slide.clientId,
        property: 'advanceAfter',
        oldValue: slide.advanceAfter,
        newValue: sourceSlide.advanceAfter,
      }),
    )

  pushSlideCommands(commands)

  const seconds = advanceSeconds(sourceSlide.advanceAfter)
  const timing = advancesAutomatically.value ? `after ${seconds}s` : 'on click'
  toast.success(__('All slides advance {0}', [timing]))
}
</script>
