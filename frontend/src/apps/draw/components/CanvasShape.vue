<script setup lang="ts">
import { computed } from 'vue'

import { shapeStyle, textInk } from '../canvas/appearance'
import { drawnLine, type ShapeLookup } from '../canvas/binding'
import { labelLayout, labelLineX, labelTextAlign, labelTextWidth } from '../canvas/labels'
import { paletteColor } from '../canvas/palette'
import { diamondPath, freeDrawPath, linePath } from '../canvas/scene'
import {
  isDiamond,
  isEllipse,
  isFreeDraw,
  isImage,
  isLine,
  isText,
  type Shape,
} from '../canvas/selection'
import { layoutText, TEXT_FONT_FAMILIES, textX } from '../canvas/text-layout'
import ArrowShape from './ArrowShape.vue'

const props = defineProps<{
  shape: Shape
  dark: boolean
  editing: boolean
  arrowScale: number
  pictureUrl: string
  shapeOf?: ShapeLookup
}>()

const style = computed(() => shapeStyle(props.shape, props.dark))
const line = computed(() => {
  const shape = props.shape
  if (!isLine(shape)) return undefined
  return props.shapeOf ? drawnLine(shape, props.shapeOf, props.arrowScale) : shape
})
const textLayout = computed(() => {
  const shape = props.shape
  return isText(shape)
    ? layoutText(shape.text, shape.width, shape.fontSize, shape.wrap, shape)
    : undefined
})
const label = computed(() => {
  const shape = props.shape
  if (isLine(shape) || isFreeDraw(shape) || isImage(shape) || isText(shape) || !shape.label)
    return undefined
  return labelLayout(shape, shape.label)
})
</script>

<template>
  <path v-if="isFreeDraw(shape)" :d="freeDrawPath(shape)" class="free-draw" :style="style" />
  <ArrowShape
    v-else-if="isLine(shape) && shape.kind === 'arrow'"
    :shape="line ?? shape"
    :gradient-id="`canvas-arrow-${shape.id}`"
    :scale="arrowScale"
    :opacity="shape.opacity ?? 1"
  />
  <path v-else-if="isLine(shape)" :d="linePath(line ?? shape)" class="drawn-line" :style="style" />
  <g
    v-else-if="isImage(shape)"
    :transform="`rotate(${shape.rotation} ${shape.x + shape.width / 2} ${shape.y + shape.height / 2})`"
    :clip-path="`url(#image-clip-${shape.id})`"
  >
    <svg
      v-if="shape.crop"
      :x="shape.x"
      :y="shape.y"
      :width="shape.width"
      :height="shape.height"
      :viewBox="`${shape.crop.x} ${shape.crop.y} ${shape.crop.width} ${shape.crop.height}`"
      preserveAspectRatio="none"
    >
      <image
        :href="pictureUrl"
        :width="shape.naturalWidth"
        :height="shape.naturalHeight"
        class="drawn-image"
        :style="style"
      />
    </svg>
    <image
      v-else
      :x="shape.x"
      :y="shape.y"
      :width="shape.width"
      :height="shape.height"
      :href="pictureUrl"
      preserveAspectRatio="none"
      class="drawn-image"
      :style="style"
    />
    <rect
      :x="shape.x"
      :y="shape.y"
      :width="shape.width"
      :height="shape.height"
      :rx="shape.cornerRadius"
      :ry="shape.cornerRadius"
      class="drawn-image-border"
      :style="style"
    />
  </g>
  <g
    v-else-if="isText(shape)"
    v-show="!editing"
    :transform="`rotate(${shape.rotation} ${shape.x + shape.width / 2} ${shape.y + shape.height / 2})`"
  >
    <rect
      v-if="shape.backgroundColor"
      :x="shape.x"
      :y="shape.y"
      :width="shape.width"
      :height="shape.height"
      :rx="shape.cornerRadius"
      :ry="shape.cornerRadius"
      :style="{
        fill: paletteColor(shape.backgroundColor, dark, 'fill'),
        opacity: shape.opacity ?? 1,
      }"
    />
    <text
      :x="textX(shape)"
      :y="shape.y + (textLayout?.baseline ?? shape.fontSize)"
      :font-size="shape.fontSize"
      class="drawn-text"
      :style="{
        fill: textInk(shape.fill, shape.backgroundColor, dark),
        opacity: shape.opacity ?? 1,
        fontFamily: TEXT_FONT_FAMILIES[shape.fontFamily ?? 'shantell'],
        fontWeight: shape.fontWeight ?? 400,
        fontStyle: shape.fontStyle ?? 'normal',
        textDecoration: shape.textDecoration ?? 'none',
        textAnchor:
          shape.textAlign === 'center' ? 'middle' : shape.textAlign === 'right' ? 'end' : 'start',
      }"
    >
      <tspan
        v-for="(line, index) in textLayout?.lines"
        :key="index"
        :x="textX(shape)"
        :dy="index ? shape.fontSize * 1.25 : 0"
        :textLength="
          shape.textAlign === 'justify' && index < (textLayout?.lines.length ?? 0) - 1
            ? shape.width
            : undefined
        "
        lengthAdjust="spacing"
      >
        {{ line }}
      </tspan>
    </text>
  </g>
  <g
    v-else
    :transform="`rotate(${shape.rotation} ${shape.x + shape.width / 2} ${shape.y + shape.height / 2})`"
  >
    <path v-if="isDiamond(shape)" :d="diamondPath(shape)" class="drawn-diamond" :style="style" />
    <ellipse
      v-else-if="isEllipse(shape)"
      :cx="shape.x + shape.width / 2"
      :cy="shape.y + shape.height / 2"
      :rx="shape.width / 2"
      :ry="shape.height / 2"
      class="drawn-ellipse"
      :style="style"
    />
    <rect
      v-else
      :x="shape.x"
      :y="shape.y"
      :width="shape.width"
      :height="shape.height"
      :rx="shape.cornerRadius"
      :ry="shape.cornerRadius"
      class="drawn-rectangle"
      :style="style"
    />
    <text
      v-if="label && !editing"
      :x="shape.x + shape.width / 2"
      :y="shape.y + shape.height / 2"
      :font-size="shape.labelFontSize ?? 16"
      class="shape-label"
      :style="{
        fill: textInk(shape.labelFill, shape.fill, dark),
        fontFamily: TEXT_FONT_FAMILIES[shape.labelFontFamily ?? 'shantell'],
        fontWeight: shape.labelFontWeight ?? 400,
        fontStyle: shape.labelFontStyle ?? 'normal',
        textDecoration: shape.labelTextDecoration ?? 'none',
        textAnchor:
          labelTextAlign(shape) === 'center'
            ? 'middle'
            : labelTextAlign(shape) === 'right'
              ? 'end'
              : 'start',
      }"
    >
      <tspan
        v-for="(line, index) in label.lines"
        :key="index"
        :x="labelLineX(shape)"
        :dy="
          index === 0
            ? -(label.lines.length - 1) * (shape.labelFontSize ?? 16) * 0.625
            : (shape.labelFontSize ?? 16) * 1.25
        "
        :textLength="
          labelTextAlign(shape) === 'justify' && index < label.lines.length - 1
            ? labelTextWidth(shape)
            : undefined
        "
        lengthAdjust="spacing"
      >
        {{ line }}
      </tspan>
    </text>
  </g>
</template>
