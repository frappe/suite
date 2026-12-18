<script setup lang="ts">
import { computed } from 'vue'

import { shapeStyle, textInk } from '../canvas/appearance'
import { labelLines, labelLineX, labelTextAlign, labelTextWidth } from '../canvas/labels'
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
}>()

const style = computed(() => shapeStyle(props.shape, props.dark))
const textLayout = computed(() => {
  const shape = props.shape
  return isText(shape)
    ? layoutText(shape.text, shape.width, shape.fontSize, shape.wrap, shape)
    : undefined
})
</script>

<template>
  <path
    v-for="draw in isFreeDraw(shape) ? [shape] : []"
    :key="draw.id"
    :d="freeDrawPath(draw)"
    class="free-draw"
    :style="style"
  />
  <ArrowShape
    v-if="isLine(shape) && shape.kind === 'arrow'"
    :shape="shape"
    :gradient-id="`canvas-arrow-${shape.id}`"
    :scale="arrowScale"
    :opacity="shape.opacity ?? 1"
  />
  <path v-else-if="isLine(shape)" :d="linePath(shape)" class="drawn-line" :style="style" />
  <g
    v-for="image in !isLine(shape) && isImage(shape) ? [shape] : []"
    :key="image.id"
    :transform="`rotate(${image.rotation} ${image.x + image.width / 2} ${image.y + image.height / 2})`"
    :clip-path="`url(#image-clip-${image.id})`"
  >
    <svg
      v-if="image.crop"
      :x="image.x"
      :y="image.y"
      :width="image.width"
      :height="image.height"
      :viewBox="`${image.crop.x} ${image.crop.y} ${image.crop.width} ${image.crop.height}`"
      preserveAspectRatio="none"
    >
      <image
        :href="pictureUrl"
        :width="image.naturalWidth"
        :height="image.naturalHeight"
        class="drawn-image"
        :style="style"
      />
    </svg>
    <image
      v-else
      :x="image.x"
      :y="image.y"
      :width="image.width"
      :height="image.height"
      :href="pictureUrl"
      preserveAspectRatio="none"
      class="drawn-image"
      :style="style"
    />
    <rect
      :x="image.x"
      :y="image.y"
      :width="image.width"
      :height="image.height"
      :rx="image.cornerRadius"
      :ry="image.cornerRadius"
      class="drawn-image-border"
      :style="style"
    />
  </g>
  <g
    v-for="rectangle in !isLine(shape) && !isFreeDraw(shape) && !isText(shape) && !isImage(shape)
      ? [shape]
      : []"
    :key="rectangle.id"
    :transform="`rotate(${rectangle.rotation} ${rectangle.x + rectangle.width / 2} ${rectangle.y + rectangle.height / 2})`"
  >
    <path
      v-if="isDiamond(rectangle)"
      :d="diamondPath(rectangle)"
      class="drawn-diamond"
      :style="style"
    />
    <ellipse
      v-else-if="isEllipse(rectangle)"
      :cx="rectangle.x + rectangle.width / 2"
      :cy="rectangle.y + rectangle.height / 2"
      :rx="rectangle.width / 2"
      :ry="rectangle.height / 2"
      class="drawn-ellipse"
      :style="style"
    />
    <rect
      v-else
      :x="rectangle.x"
      :y="rectangle.y"
      :width="rectangle.width"
      :height="rectangle.height"
      :rx="rectangle.cornerRadius"
      :ry="rectangle.cornerRadius"
      class="drawn-rectangle"
      :style="style"
    />
    <text
      v-if="rectangle.label && !editing"
      :x="rectangle.x + rectangle.width / 2"
      :y="rectangle.y + rectangle.height / 2"
      :font-size="rectangle.labelFontSize ?? 16"
      class="shape-label"
      :style="{
        fill: textInk(rectangle.labelFill, rectangle.fill, dark),
        fontFamily: TEXT_FONT_FAMILIES[rectangle.labelFontFamily ?? 'shantell'],
        fontWeight: rectangle.labelFontWeight ?? 400,
        fontStyle: rectangle.labelFontStyle ?? 'normal',
        textDecoration: rectangle.labelTextDecoration ?? 'none',
        textAnchor:
          labelTextAlign(rectangle) === 'center'
            ? 'middle'
            : labelTextAlign(rectangle) === 'right'
              ? 'end'
              : 'start',
      }"
    >
      <tspan
        v-for="(line, index) in labelLines(rectangle)"
        :key="index"
        :x="labelLineX(rectangle)"
        :dy="
          index === 0
            ? -(labelLines(rectangle).length - 1) * (rectangle.labelFontSize ?? 16) * 0.625
            : (rectangle.labelFontSize ?? 16) * 1.25
        "
        :textLength="
          labelTextAlign(rectangle) === 'justify' && index < labelLines(rectangle).length - 1
            ? labelTextWidth(rectangle)
            : undefined
        "
        lengthAdjust="spacing"
      >
        {{ line }}
      </tspan>
    </text>
  </g>
  <g
    v-for="text in !isLine(shape) && isText(shape) ? [shape] : []"
    v-show="!editing"
    :key="text.id"
    :transform="`rotate(${text.rotation} ${text.x + text.width / 2} ${text.y + text.height / 2})`"
  >
    <rect
      v-if="text.backgroundColor"
      :x="text.x"
      :y="text.y"
      :width="text.width"
      :height="text.height"
      :rx="text.cornerRadius"
      :ry="text.cornerRadius"
      :style="{
        fill: paletteColor(text.backgroundColor, dark, 'fill'),
        opacity: text.opacity ?? 1,
      }"
    />
    <text
      :x="textX(text)"
      :y="text.y + (textLayout?.baseline ?? text.fontSize)"
      :font-size="text.fontSize"
      class="drawn-text"
      :style="{
        fill: textInk(text.fill, text.backgroundColor, dark),
        opacity: text.opacity ?? 1,
        fontFamily: TEXT_FONT_FAMILIES[text.fontFamily ?? 'shantell'],
        fontWeight: text.fontWeight ?? 400,
        fontStyle: text.fontStyle ?? 'normal',
        textDecoration: text.textDecoration ?? 'none',
        textAnchor:
          text.textAlign === 'center' ? 'middle' : text.textAlign === 'right' ? 'end' : 'start',
      }"
    >
      <tspan
        v-for="(line, index) in textLayout?.lines"
        :key="index"
        :x="textX(text)"
        :dy="index ? text.fontSize * 1.25 : 0"
        :textLength="
          text.textAlign === 'justify' && index < (textLayout?.lines.length ?? 0) - 1
            ? text.width
            : undefined
        "
        lengthAdjust="spacing"
      >
        {{ line }}
      </tspan>
    </text>
  </g>
</template>
