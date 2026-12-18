<script setup lang="ts">
import { computed } from 'vue'

import { useTheme } from '@/platform/theme'

import { textInk } from '../canvas/appearance'
import { useDrawingDocument } from '../canvas/drawingDocument'
import { paletteColor } from '../canvas/palette'
import {
  diamondPath,
  freeDrawPath,
  isClosedFreeDraw,
  linePath,
  type ImageShape,
  type RectangleShape,
  type TextShape,
} from '../canvas/scene'
import { isFreeDraw, isLine, type Shape } from '../canvas/selection'
import { layoutText, TEXT_FONT_FAMILIES } from '../canvas/text-layout'
import ArrowShape from './ArrowShape.vue'

const props = defineProps<{
  shapes: Shape[]
  arrowScale: number
}>()
const drawing = useDrawingDocument()
const { resolvedMode: colorScheme } = useTheme()
const dark = computed(() => colorScheme.value === 'dark')
const textLayouts = computed(
  () =>
    new Map(
      props.shapes
        .filter(isText)
        .map((shape) => [
          shape.id,
          layoutText(shape.text, shape.width, shape.fontSize, shape.wrap, shape),
        ]),
    ),
)
const labelLayouts = computed(
  () =>
    new Map(
      props.shapes
        .filter(
          (shape): shape is RectangleShape =>
            !isLine(shape) && !isFreeDraw(shape) && Boolean(shape.label),
        )
        .map((shape) => [
          shape.id,
          layoutText(shape.label ?? '', labelWidth(shape), shape.labelFontSize ?? 16, true, {
            fontFamily: shape.labelFontFamily,
          }),
        ]),
    ),
)

function isImage(shape: Shape): shape is ImageShape {
  return 'kind' in shape && shape.kind === 'image'
}

function isText(shape: Shape): shape is TextShape {
  return 'kind' in shape && shape.kind === 'text'
}

function isDiamond(shape: Shape): boolean {
  return 'kind' in shape && shape.kind === 'diamond'
}

function isEllipse(shape: Shape): boolean {
  return 'kind' in shape && shape.kind === 'ellipse'
}

function rotation(shape: RectangleShape): string {
  return `rotate(${shape.rotation} ${shape.x + shape.width / 2} ${shape.y + shape.height / 2})`
}

function stroke(shape: Shape): string {
  return shape.stroke === null
    ? 'none'
    : (paletteColor(shape.stroke, dark.value) ?? 'var(--draw-ink, var(--ink-gray-9))')
}

function fill(shape: RectangleShape): string {
  return paletteColor(shape.fill, dark.value, 'fill') ?? 'none'
}

function labelWidth(shape: RectangleShape): number {
  const width = isDiamond(shape) || isEllipse(shape) ? shape.width / Math.SQRT2 : shape.width
  return Math.max(1, width - 24)
}

function textX(shape: TextShape): number {
  if (shape.textAlign === 'center') return shape.x + shape.width / 2
  if (shape.textAlign === 'right') return shape.x + shape.width
  return shape.x
}

function shapeMemo(shape: Shape): unknown[] {
  return [
    shape,
    dark.value,
    isLine(shape) && shape.kind === 'arrow' ? props.arrowScale : 0,
    isImage(shape) ? drawing.pictureUrl(shape.src) : '',
    isText(shape) ? textLayouts.value.get(shape.id) : labelLayouts.value.get(shape.id),
  ]
}
</script>

<template>
  <g>
    <g
      v-for="shape in shapes"
      :key="shape.id"
      v-memo="shapeMemo(shape)"
      :opacity="shape.opacity ?? 1"
      pointer-events="none"
    >
      <template v-if="isLine(shape)">
        <ArrowShape
          v-if="shape.kind === 'arrow'"
          :shape="shape"
          :gradient-id="`minimap-arrow-${shape.id}`"
          :scale="arrowScale"
        />
        <path
          v-else
          class="minimap-stroke"
          :d="linePath(shape)"
          fill="none"
          :stroke="stroke(shape)"
        />
      </template>
      <path
        v-else-if="isFreeDraw(shape)"
        class="minimap-stroke"
        :d="freeDrawPath(shape)"
        :stroke="stroke(shape)"
        :fill="isClosedFreeDraw(shape) ? fill(shape) : 'none'"
      />
      <g v-else :transform="rotation(shape)">
        <template v-if="isImage(shape)">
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
              :href="drawing.pictureUrl(shape.src)"
              :width="shape.naturalWidth"
              :height="shape.naturalHeight"
            />
          </svg>
          <image
            v-else
            :href="drawing.pictureUrl(shape.src)"
            :x="shape.x"
            :y="shape.y"
            :width="shape.width"
            :height="shape.height"
            preserveAspectRatio="none"
          />
          <rect
            class="minimap-stroke"
            :x="shape.x"
            :y="shape.y"
            :width="shape.width"
            :height="shape.height"
            fill="none"
            :stroke="stroke(shape)"
          />
        </template>
        <template v-else-if="isText(shape)">
          <rect
            v-if="shape.backgroundColor"
            :x="shape.x"
            :y="shape.y"
            :width="shape.width"
            :height="shape.height"
            :fill="paletteColor(shape.backgroundColor, dark, 'fill')"
          />
          <text
            :x="textX(shape)"
            :y="shape.y + (textLayouts.get(shape.id)?.baseline ?? shape.fontSize)"
            :font-size="shape.fontSize"
            :fill="textInk(shape.fill, shape.backgroundColor, dark)"
            :font-family="TEXT_FONT_FAMILIES[shape.fontFamily ?? 'shantell']"
            :font-weight="shape.fontWeight ?? 400"
            :font-style="shape.fontStyle ?? 'normal'"
            :text-decoration="shape.textDecoration ?? 'none'"
            :text-anchor="
              shape.textAlign === 'center'
                ? 'middle'
                : shape.textAlign === 'right'
                  ? 'end'
                  : 'start'
            "
          >
            <tspan
              v-for="(line, index) in textLayouts.get(shape.id)?.lines"
              :key="index"
              :x="textX(shape)"
              :dy="index ? shape.fontSize * 1.25 : 0"
              :textLength="
                shape.textAlign === 'justify' &&
                index < (textLayouts.get(shape.id)?.lines.length ?? 0) - 1
                  ? shape.width
                  : undefined
              "
              lengthAdjust="spacing"
            >
              {{ line }}
            </tspan>
          </text>
        </template>
        <path
          v-else-if="isDiamond(shape)"
          class="minimap-stroke"
          :d="diamondPath(shape)"
          :fill="fill(shape)"
          :stroke="stroke(shape)"
        />
        <ellipse
          v-else-if="isEllipse(shape)"
          class="minimap-stroke"
          :cx="shape.x + shape.width / 2"
          :cy="shape.y + shape.height / 2"
          :rx="shape.width / 2"
          :ry="shape.height / 2"
          :fill="fill(shape)"
          :stroke="stroke(shape)"
        />
        <rect
          v-else
          class="minimap-stroke"
          :x="shape.x"
          :y="shape.y"
          :width="shape.width"
          :height="shape.height"
          :rx="shape.cornerRadius"
          :fill="fill(shape)"
          :stroke="stroke(shape)"
        />
        <text
          v-if="!isImage(shape) && !isText(shape) && shape.label"
          :x="shape.x + shape.width / 2"
          :y="shape.y + shape.height / 2"
          :font-size="shape.labelFontSize ?? 16"
          :fill="textInk(shape.labelFill, shape.fill, dark)"
          :font-family="TEXT_FONT_FAMILIES[shape.labelFontFamily ?? 'shantell']"
          text-anchor="middle"
          dominant-baseline="middle"
        >
          <tspan
            v-for="(line, index) in labelLayouts.get(shape.id)?.lines"
            :key="index"
            :x="shape.x + shape.width / 2"
            :dy="
              index
                ? (shape.labelFontSize ?? 16) * 1.25
                : -((labelLayouts.get(shape.id)?.lines.length ?? 1) - 1) *
                  (shape.labelFontSize ?? 16) *
                  0.625
            "
          >
            {{ line }}
          </tspan>
        </text>
      </g>
    </g>
  </g>
</template>

<style scoped>
.minimap-stroke {
  stroke-width: 1px;
  vector-effect: non-scaling-stroke;
  stroke-linecap: round;
  stroke-linejoin: round;
}
</style>
