<template>
  <Section :label="__('Paragraph')">
    <PropertyRow :label="__('Align')">
      <TabButtons
        :modelValue="editorStyles.textAlign ?? undefined"
        :options="alignOptions"
        @update:modelValue="(value) => updateProperty('textAlign', value)"
      />
    </PropertyRow>
    <PropertyRow v-if="showListStyle" :label="__('List style')">
      <TabButtons
        :modelValue="listStyle"
        :options="listStyleOptions"
        @update:modelValue="(value) => updateProperty('list', value)"
      />
    </PropertyRow>
    <NumberControl
      :modelValue="parseFloat(String(editorStyles.lineHeight ?? '')) || 1.5"
      :label="__('Line height')"
      :min="1"
      :max="5"
      :max-digits="3"
      :step="0.1"
      @update:modelValue="(value) => updateProperty('lineHeight', parseFloat(String(value)))"
    />
    <NumberControl
      :modelValue="editorStyles.letterSpacing || 0"
      :label="__('Letter spacing')"
      suffix="px"
      :min="-10"
      :max="50"
      :max-digits="3"
      :step="1"
      @update:modelValue="(value) => updateProperty('letterSpacing', parseFloat(String(value)))"
    />
  </Section>
</template>

<script setup lang="ts">
import { TabButtons } from 'frappe-ui'
import { computed } from 'vue'

import NumberControl from '@/apps/slides/components/controls/NumberControl.vue'
import PropertyRow from '@/apps/slides/components/controls/PropertyRow.vue'
import Section from '@/apps/slides/components/controls/Section.vue'
import { useTextEditor } from '@/apps/slides/composables/useTextEditor'
import { activeElement, activeElements, focusElementId } from '@/apps/slides/stores/element'

const { editorStyles, updateProperty } = useTextEditor()

const alignOptions = [
  { value: 'left', label: 'Align left', icon: 'lucide-align-left' },
  { value: 'center', label: 'Align center', icon: 'lucide-align-center' },
  { value: 'right', label: 'Align right', icon: 'lucide-align-right' },
  { value: 'justify', label: 'Justify', icon: 'lucide-align-justify' },
]

const listStyleOptions = [
  { value: 'none', label: 'None', icon: 'lucide-ban' },
  { value: 'bullet', label: 'Bulleted', icon: 'lucide-list' },
  { value: 'ordered', label: 'Numbered', icon: 'lucide-list-ordered' },
]

const listStyle = computed(() =>
  editorStyles.orderedList ? 'ordered' : editorStyles.bulletList ? 'bullet' : 'none',
)

const showListStyle = computed(
  () =>
    activeElements.value.every((el: { type?: string }) => el.type !== 'table') ||
    focusElementId.value === activeElement.value?.id,
)
</script>
