<template>
  <Section :label="__('Arrange')">
    <ButtonGroup :label="__('Order')" :options="orderOptions" @select="arrangeElements" />
    <ButtonGroup
      :label="__('Align horizontal')"
      :options="alignHorizontalOptions"
      :active="alignedDirections"
      @select="alignElement"
      @hover="onAlignHover"
    />
    <ButtonGroup
      :label="__('Align vertical')"
      :options="alignVerticalOptions"
      :active="alignedDirections"
      @select="alignElement"
      @hover="onAlignHover"
    />
    <ButtonGroup
      v-if="!isOnlyLines"
      :label="__('Flip')"
      :options="flipOptions"
      @select="flipElements"
    />
  </Section>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import ButtonGroup from '@/apps/slides/components/controls/ButtonGroup.vue'
import Section from '@/apps/slides/components/controls/Section.vue'
import AlignBottom from '@/apps/slides/icons/AlignBottom.vue'
import AlignCenter from '@/apps/slides/icons/AlignCenter.vue'
import AlignCenterVertical from '@/apps/slides/icons/AlignCenterVertical.vue'
import AlignLeft from '@/apps/slides/icons/AlignLeft.vue'
import AlignRight from '@/apps/slides/icons/AlignRight.vue'
import AlignTop from '@/apps/slides/icons/AlignTop.vue'
import Backward from '@/apps/slides/icons/Backward.vue'
import BringToFront from '@/apps/slides/icons/BringToFront.vue'
import FlipHorizontal from '@/apps/slides/icons/FlipHorizontal.vue'
import FlipVertical from '@/apps/slides/icons/FlipVertical.vue'
import Forward from '@/apps/slides/icons/Forward.vue'
import SendToBack from '@/apps/slides/icons/SendToBack.vue'
import { activeElementIds, activeElements, flipElements } from '@/apps/slides/stores/element'
import { alignElement, arrangeElements, getAlignedDirections } from '@/apps/slides/stores/placement'
import { guideVisibilityMap } from '@/apps/slides/stores/slide'

const orderOptions = [
  { value: 'front', label: 'Bring to front', icon: BringToFront },
  { value: 'back', label: 'Send to back', icon: SendToBack },
  { value: 'forward', label: 'Bring forward', icon: Forward },
  { value: 'backward', label: 'Send backward', icon: Backward },
]

const alignHorizontalOptions = [
  { value: 'left', label: 'Align left', icon: AlignLeft },
  { value: 'horizontalCenter', label: 'Align center', icon: AlignCenter },
  { value: 'right', label: 'Align right', icon: AlignRight },
]

const alignVerticalOptions = [
  { value: 'top', label: 'Align top', icon: AlignTop },
  { value: 'verticalCenter', label: 'Align middle', icon: AlignCenterVertical },
  { value: 'bottom', label: 'Align bottom', icon: AlignBottom },
]

const isOnlyLines = computed(() =>
  activeElements.value.every((el: { shapeType?: string }) => el.shapeType === 'line'),
)

const flipOptions = [
  { value: 'horizontal', label: 'Flip horizontal', icon: FlipHorizontal },
  { value: 'vertical', label: 'Flip vertical', icon: FlipVertical },
]

const alignedDirections = computed(() => getAlignedDirections())

const alignGuideMap = {
  left: 'leftEdge',
  horizontalCenter: 'centerY',
  right: 'rightEdge',
  top: 'topEdge',
  verticalCenter: 'centerX',
  bottom: 'bottomEdge',
} as const

const isAlignDirection = (dir: string): dir is keyof typeof alignGuideMap => dir in alignGuideMap

const onAlignHover = (direction: string | null) => {
  Object.assign(guideVisibilityMap, {
    centerX: false,
    centerY: false,
    leftEdge: false,
    rightEdge: false,
    topEdge: false,
    bottomEdge: false,
  })
  if (!direction || activeElementIds.value.length > 1 || !isAlignDirection(direction)) return
  guideVisibilityMap[alignGuideMap[direction]] = true
}
</script>
