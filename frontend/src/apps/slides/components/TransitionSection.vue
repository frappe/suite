<template>
  <Section :label="__('Transition')">
    <PropertyRow :label="__('Effect')">
      <Select
        :model-value="currentSlide.transition || 'None'"
        variant="ghost"
        :options="transitionOptions"
        class="-me-1"
        @update:model-value="setSlideTransition"
      >
        <template #trigger="{ selectedOption }">
          <span :class="selectValueClasses">{{ selectedOption?.label }}</span>
          <span :class="chevronClasses" />
        </template>
      </Select>
    </PropertyRow>

    <template v-if="hasTransition">
      <NumberControl
        :model-value="parseFloat(String(currentSlide.transitionDuration ?? '')) || 0"
        :label="__('Duration')"
        suffix="s"
        :min="0"
        :max="4"
        :max-digits="1"
        :step="0.1"
        @update:model-value="duration.set"
        @change-start="duration.begin"
        @change-end="duration.commit"
      />

      <PropertyRow
        v-if="currentSlide.transition == 'Magic Move'"
        :label="__('Fade unmatched elements')"
      >
        <Checkbox
          size="sm"
          class="cursor-pointer"
          :model-value="Boolean(currentSlide.fadeUnmatchedElements)"
          @update:model-value="setFadeUnmatched"
        />
      </PropertyRow>
    </template>

    <Button
      class="w-full"
      :label="__('Apply transition to all slides')"
      @click="applyTransitionToAllSlides"
    >
      <template #prefix>
        <span class="lucide-check-check size-3.5" aria-hidden="true" />
      </template>
    </Button>
  </Section>
</template>

<script setup lang="ts">
import { Button, Checkbox, Select, toast } from 'frappe-ui'
import { computed } from 'vue'

import NumberControl from '@/apps/slides/components/controls/NumberControl.vue'
import PropertyRow from '@/apps/slides/components/controls/PropertyRow.vue'
import Section from '@/apps/slides/components/controls/Section.vue'
import { pushSlideCommands, useSlideProperty } from '@/apps/slides/composables/editProperty'
import { editSlideCommand } from '@/apps/slides/stores/commands'
import { commandHistory } from '@/apps/slides/stores/historyMeta'
import { currentSlide, slideIndex, slides } from '@/apps/slides/stores/slide'
import { getCommandsToSetTransition } from '@/apps/slides/stores/transition'
import type { SlideData } from '@/apps/slides/types'
import { chevronClasses, selectValueClasses } from '@/apps/slides/utils/constants'
import { translate as __ } from '@/platform/translation'

const duration = useSlideProperty('transitionDuration')

const transitionOptions = [
  { label: 'None', value: 'None' },
  { label: 'Fade', value: 'Fade' },
  { label: 'Slide in', value: 'Slide In' },
  { label: 'Magic Move', value: 'Magic Move' },
]

const hasTransition = computed(
  () => currentSlide.value.transition && currentSlide.value.transition != 'None',
)

const setSlideTransition = (option: string | number | null | undefined) => {
  const value = option != null ? String(option) : undefined
  pushSlideCommands(
    getCommandsToSetTransition(currentSlide.value, {
      transition: value,
      transitionDuration: value == 'None' ? 0 : 1,
      fadeUnmatchedElements: value == 'Magic Move',
    }),
  )
}

const setFadeUnmatched = (value: boolean | 0 | 1 | undefined) => {
  if (Boolean(value) === Boolean(currentSlide.value.fadeUnmatchedElements)) return
  commandHistory?.execute(
    editSlideCommand({
      slideId: currentSlide.value.clientId,
      property: 'fadeUnmatchedElements',
      oldValue: currentSlide.value.fadeUnmatchedElements,
      newValue: Boolean(value),
    }),
  )
}

const applyTransitionToAllSlides = () => {
  const sourceSlide: SlideData = currentSlide.value
  const allSlides: SlideData[] = slides.value
  const commands: unknown[] = []

  allSlides.forEach((slide, index) => {
    if (index === slideIndex.value) return
    commands.push(
      ...getCommandsToSetTransition(slide, {
        transition: sourceSlide.transition,
        transitionDuration: sourceSlide.transitionDuration,
        fadeUnmatchedElements: sourceSlide.fadeUnmatchedElements,
      }),
    )
  })

  pushSlideCommands(commands)

  toast.success(
    hasTransition.value
      ? __('Transition applied to all slides')
      : __('Transitions removed from all slides'),
  )
}
</script>
