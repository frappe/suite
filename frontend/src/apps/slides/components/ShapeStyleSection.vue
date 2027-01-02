<template>
  <Section :label="__('Style')">
    <PropertyRow :label="__('Stroke style')">
      <LineStyleSelect
        :modelValue="displayStrokeStyle"
        :options="strokeStyleOptions"
        @update:modelValue="setStrokeStyle"
      />
    </PropertyRow>
    <NumberControl
      :modelValue="firstEditableElement.strokeWidth ?? 0"
      :label="__('Stroke width')"
      suffix="px"
      :min="strokeMin"
      :max="50"
      :max-digits="3"
      :step="0.5"
      @update:modelValue="strokeWidth.set"
      @change-start="strokeWidth.begin"
      @change-end="strokeWidth.commit"
    />
    <PropertyRow :label="__('Stroke color')">
      <ColorPicker
        :modelValue="firstEditableElement.strokeColor"
        @update:modelValue="strokeColor.set"
        @colordown="strokeColor.begin"
        @colorup="strokeColor.commit"
      />
    </PropertyRow>
    <PropertyRow v-if="!hasLine" :label="__('Fill color')">
      <ColorPicker
        :modelValue="firstEditableElement.fillColor"
        @update:modelValue="fillColor.set"
        @colordown="fillColor.begin"
        @colorup="fillColor.commit"
      />
    </PropertyRow>
    <NumberControl
      v-if="isRectangleSelection"
      :modelValue="firstEditableElement.borderRadius ?? 0"
      :label="__('Corner radius')"
      suffix="px"
      :min="0"
      :max="MAX_BORDER_RADIUS"
      :max-digits="3"
      :step="0.5"
      @update:modelValue="borderRadius.set"
      @change-start="borderRadius.begin"
      @change-end="borderRadius.commit"
    />
    <template v-if="isLineSelection">
      <PropertyRow v-if="activeElement?.connector" :label="__('Line type')">
        <TabButtons
          :modelValue="activeElement.connector.route"
          :options="lineTypes"
          @update:modelValue="setLineType"
        />
      </PropertyRow>
      <PropertyRow :label="__('Line start')">
        <ArrowheadSelect
          :modelValue="normalizeMarker(firstEditableElement.markerStart) ?? 'none'"
          mirrored
          @update:modelValue="(value) => setMarker('markerStart', value)"
        />
      </PropertyRow>
      <PropertyRow :label="__('Line end')">
        <ArrowheadSelect
          :modelValue="normalizeMarker(firstEditableElement.markerEnd) ?? 'none'"
          @update:modelValue="(value) => setMarker('markerEnd', value)"
        />
      </PropertyRow>
    </template>
  </Section>
</template>

<script setup lang="ts">
import { TabButtons } from 'frappe-ui'
import { computed } from 'vue'

import ArrowheadSelect from '@/apps/slides/components/controls/ArrowheadSelect.vue'
import ColorPicker from '@/apps/slides/components/controls/ColorPicker.vue'
import LineStyleSelect from '@/apps/slides/components/controls/LineStyleSelect.vue'
import NumberControl from '@/apps/slides/components/controls/NumberControl.vue'
import PropertyRow from '@/apps/slides/components/controls/PropertyRow.vue'
import Section from '@/apps/slides/components/controls/Section.vue'
import {
  setElementProperties,
  setElementProperty,
  useElementProperty,
} from '@/apps/slides/composables/editProperty'
import LineElbow from '@/apps/slides/icons/LineElbow.vue'
import LineStraight from '@/apps/slides/icons/LineStraight.vue'
import {
  activeElement,
  activeElements,
  firstEditableElement,
  rememberMarkers,
} from '@/apps/slides/stores/element'
import { getTargetBox } from '@/apps/slides/stores/interaction'
import type { SlideElementData } from '@/apps/slides/types'
import { routeConnector } from '@/apps/slides/utils/connectors'
import { MAX_BORDER_RADIUS } from '@/apps/slides/utils/constants'
import { normalizeMarker } from '@/apps/slides/utils/lineMarkers'
import { setStrokeWidthInPlace } from '@/apps/slides/utils/shapeGeometry'

const strokeStyleOptions = [
  { label: 'Solid', value: 'solid' },
  { label: 'Dashed', value: 'dashed' },
  { label: 'Dotted', value: 'dotted' },
]

const displayStrokeStyle = computed(() => firstEditableElement.value.strokeStyle || 'solid')

const setStrokeStyle = (value: string | undefined) => setElementProperty('strokeStyle', value)

const lineTypes = [
  { value: 'straight', label: 'Straight', icon: LineStraight },
  { value: 'elbow', label: 'Elbow', icon: LineElbow },
]

const setLineType = (route: string | number) => {
  const line = activeElement.value
  const connector = { ...line.connector, route: String(route) }
  const boxFor = (end: { elementId?: string } | null | undefined) =>
    end && getTargetBox(end.elementId)
  const geometry = routeConnector(
    { ...line, connector },
    boxFor(connector.start),
    boxFor(connector.end),
  )
  const geometryProperties = ['left', 'top', 'width', 'height', 'rotation', 'points'] as const
  setElementProperties([
    { property: 'connector', oldValue: line.connector, newValue: connector },
    ...geometryProperties.map((property) => ({
      property,
      oldValue: line[property],
      newValue: geometry[property],
    })),
  ])
}

const setMarker = (property: 'markerStart' | 'markerEnd', value: string | undefined) => {
  setElementProperty(property, value)
  rememberMarkers(firstEditableElement.value)
}

const hasLine = computed(() =>
  activeElements.value.some((el: SlideElementData) => el.shapeType === 'line'),
)
const isLineSelection = computed(() =>
  activeElements.value.every((el: SlideElementData) => el.shapeType === 'line'),
)
const isRectangleSelection = computed(() =>
  activeElements.value.every((el: SlideElementData) => el.shapeType === 'rectangle'),
)

const strokeMin = computed(() => (hasLine.value ? 0.5 : 0))

const borderRadius = useElementProperty('borderRadius')

const strokeWidthProperty = useElementProperty('strokeWidth')
const strokeWidth = {
  ...strokeWidthProperty,
  begin: () => strokeWidthProperty.begin(['strokeWidth', 'top', 'height']),
  set: (value: number | undefined) =>
    strokeWidthProperty.setEach((el: SlideElementData) => setStrokeWidthInPlace(el, value)),
}

const fillColor = useElementProperty('fillColor')
const strokeColor = useElementProperty('strokeColor')
</script>
