<template>
  <Popover bare @update:open="(open) => open && syncCurrentColor()">
    <template #trigger>
      <div
        class="me-0.5 size-4 cursor-pointer rounded-1 ring-[1.5px] ring-outline-gray-2 ring-offset-1"
        :style="{ backgroundColor: currentColor }"
      ></div>
    </template>
    <template #default>
      <div
        class="m-2 rounded-6 border border-outline-elevation-2 bg-surface-elevation-2 p-3 shadow-xl"
        @mousedown="dropTypedHex"
      >
        <div class="flex flex-col gap-3">
          <div
            ref="shadeSlider"
            class="cursor-pointer rounded-t-4 shadow-xl"
            :style="shadeStyles"
            @mousedown="handleUpdateShade"
          >
            <div
              class="relative size-3 rounded-4 border shadow-md transition-transform duration-200 ease-in-out hover:scale-[1.2]"
              :style="shadeRectStyles"
            ></div>
          </div>
          <div class="flex h-8 justify-between py-1">
            <div
              class="h-full w-6 rounded-1 ring-1 ring-outline-gray-1 ring-offset-1"
              :style="{ backgroundColor: currentColor }"
            ></div>
            <div class="flex flex-col justify-between px-1">
              <div
                ref="colorSlider"
                :class="sliderClasses"
                :style="colorSliderStyles"
                @mousedown="handleUpdateHue"
              >
                <div
                  :class="sliderCursorClasses"
                  :style="{ left: hueCursorLeft, top: '-0.25rem' }"
                ></div>
              </div>
              <div
                ref="opacitySlider"
                :class="sliderClasses"
                :style="opacitySliderStyles"
                @mousedown="handleUpdateOpacity"
              >
                <div
                  :class="sliderCursorClasses"
                  :style="{ left: opacityCursorLeft, top: '-0.25rem' }"
                ></div>
              </div>
            </div>
          </div>
          <div class="flex items-center gap-2">
            <Input
              :key="revertKey"
              type="text"
              :placeholder="__('Set color')"
              :aria-label="__('Hex color input')"
              :value="getDisplayColor()"
              class="max-w-[94px] border-none text-sm"
              @input="markHexTyped"
              @change="applyTypedHex"
              @keydown.enter.prevent.stop="handleEnterKey"
              @click="handleColorInputClick"
            />

            <div class="flex justify-center">
              <Button
                class="flex items-center justify-center rounded-4 text-ink-gray-6 transition-colors hover:bg-surface-gray-3"
                :title="__('Copy color')"
                @click="handleClipboardCopy"
              >
                <span class="lucide-clipboard size-3.5 text-ink-gray-7" aria-hidden="true" />
              </Button>
            </div>

            <div class="flex justify-center">
              <Button
                v-if="isSupported"
                class="flex items-center justify-center rounded-4 transition-colors hover:bg-surface-gray-3"
                :title="__('Pick color from screen')"
                @click="openEyeDropper"
              >
                <EyeDropper class="size-3.5 text-ink-gray-7" />
              </Button>
            </div>
          </div>
        </div>
      </div>
    </template>
  </Popover>
</template>

<script setup lang="ts">
import { useElementBounding, useEyeDropper } from '@vueuse/core'
import { Button, TextInput as Input, Popover } from 'frappe-ui'
import tinycolor from 'tinycolor2'
import { computed, ref, unref, useTemplateRef, watch } from 'vue'

import opacityCheckered from '@/apps/slides/assets/opacityCheckered.png'
import EyeDropper from '@/apps/slides/icons/EyeDropper.vue'
import { copyToClipboard } from '@/apps/slides/stores/copyPaste'

const shadeSlider = useTemplateRef<HTMLDivElement>('shadeSlider')
const colorSlider = useTemplateRef<HTMLDivElement>('colorSlider')

const colorRect = useElementBounding(colorSlider)
const shadeRect = useElementBounding(shadeSlider)

const { isSupported, sRGBHex, open } = useEyeDropper()

const SLIDER_WIDTH = 125
const SHADE_RECT_WIDTH = 170
const SHADE_RECT_HEIGHT = 130

const sliderClasses = 'h-1/5 rounded-4 cursor-pointer'
const sliderCursorClasses =
  'relative size-[0.8rem] rounded-4 shadow border bg-white hover:scale-[1.1] transition-transform duration-200 ease-in-out'

const props = defineProps<{
  modelValue?: string | null
}>()

const emit = defineEmits<{
  colordown: []
  colorup: []
  'update:modelValue': [value: string]
}>()

const currentColor = computed({
  get: () => props.modelValue ?? undefined,
  set: (value: string | undefined) => {
    if (value !== undefined) emit('update:modelValue', value)
  },
})

const currentHue = ref<tinycolor.Instance>()
const currentOpacity = ref(1)

const revertKey = ref(0)
const hexTyped = ref(false)

const colorHue = ref(0)
const colorSaturation = ref(0)
const colorValue = ref(0)

const shadeStyles = computed(() => {
  return {
    background: `linear-gradient(transparent, black), linear-gradient(to right, white, ${currentHue.value})`,
    width: `${SHADE_RECT_WIDTH}px`,
    height: `${SHADE_RECT_HEIGHT}px`,
  }
})

const colorSliderStyles = computed(() => {
  return {
    width: `${SLIDER_WIDTH}px`,
    background: `linear-gradient(to right, rgb(255, 0, 0), rgb(255, 0, 255), rgb(0, 0, 255), rgb(0, 255, 255), rgb(0, 255, 0), rgb(255, 255, 0), rgb(255, 0, 0))`,
  }
})

const opacitySliderStyles = computed(() => {
  const clear = tinycolor(currentColor.value).setAlpha(0).toRgbString()
  const solid = tinycolor(currentColor.value).setAlpha(1).toRgbString()
  return {
    backgroundImage: `linear-gradient(to right, ${clear}, ${solid}), url('${opacityCheckered}')`,
    backgroundSize: 'cover',
    backgroundPosition: 'center',
    backgroundRepeat: 'no-repeat',
  }
})

const shadeRectStyles = computed(() => {
  return {
    backgroundColor: currentColor.value,
    left: shadeCursorLeft.value,
    top: shadeCursorTop.value,
  }
})

const handleUpdateHue = (e: MouseEvent) => {
  emit('colordown')
  updateHue(e)
  window.addEventListener('mousemove', updateHue)
  window.addEventListener('mouseup', endUpdateHue)
}

const hueCursorLeft = computed(() => {
  return `${SLIDER_WIDTH - (colorHue.value / 360) * SLIDER_WIDTH - 6}px`
})

const opacityCursorLeft = computed(() => {
  return `${currentOpacity.value * SLIDER_WIDTH - 6}px`
})

const shadeCursorLeft = computed(() => {
  return `${colorSaturation.value * SHADE_RECT_WIDTH - 6}px`
})

const shadeCursorTop = computed(() => {
  return `${(1 - colorValue.value) * SHADE_RECT_HEIGHT - 6}px`
})

const updateHue = (e: MouseEvent) => {
  e.preventDefault()
  const clientX = e.clientX - unref(colorRect.left)

  const x = Math.min(Math.max(clientX, 0), SLIDER_WIDTH)
  colorHue.value = 360 - (360 * x) / SLIDER_WIDTH

  currentHue.value = tinycolor({ h: colorHue.value, s: 1, l: 0.5 })

  currentColor.value = tinycolor
    .fromRatio({
      h: colorHue.value,
      s: colorSaturation.value * 100,
      v: colorValue.value * 100,
      a: currentOpacity.value,
    })
    .toHex8String()
}

const endUpdateHue = () => {
  emit('colorup')
  window.removeEventListener('mousemove', updateHue)
  window.removeEventListener('mouseup', endUpdateHue)
}

const handleUpdateShade = (e: MouseEvent) => {
  emit('colordown')
  updateShade(e)
  window.addEventListener('mousemove', updateShade)
  window.addEventListener('mouseup', endUpdateShade)
}

const updateShade = (e: MouseEvent) => {
  e.preventDefault()

  const clientX = e.clientX - unref(shadeRect.left)
  const clientY = e.clientY - unref(shadeRect.top)

  const x = Math.min(Math.max(clientX, 0), SHADE_RECT_WIDTH)
  const y = Math.min(Math.max(clientY, 0), SHADE_RECT_HEIGHT)

  colorSaturation.value = x / SHADE_RECT_WIDTH
  colorValue.value = 1 - y / SHADE_RECT_HEIGHT

  currentColor.value = tinycolor({
    h: colorHue.value,
    s: colorSaturation.value * 100,
    v: colorValue.value * 100,
    a: currentOpacity.value,
  }).toHex8String()
}

const endUpdateShade = () => {
  emit('colorup')
  window.removeEventListener('mousemove', updateShade)
  window.removeEventListener('mouseup', endUpdateShade)
}

const handleUpdateOpacity = (e: MouseEvent) => {
  emit('colordown')
  updateOpacity(e)
  window.addEventListener('mousemove', updateOpacity)
  window.addEventListener('mouseup', endUpdateOpacity)
}

const updateOpacity = (e: MouseEvent) => {
  e.preventDefault()

  const clientX = e.clientX - unref(colorRect.left)

  const x = Math.min(Math.max(clientX, 0), SLIDER_WIDTH)

  currentOpacity.value = x / SLIDER_WIDTH
  currentColor.value = tinycolor(currentColor.value).setAlpha(currentOpacity.value).toHex8String()
}

const endUpdateOpacity = () => {
  emit('colorup')
  window.removeEventListener('mousemove', updateOpacity)
  window.removeEventListener('mouseup', endUpdateOpacity)
}

const syncCurrentColor = () => {
  const initialHsv = tinycolor(currentColor.value).toHsv()

  colorHue.value = initialHsv.h
  colorSaturation.value = initialHsv.s
  colorValue.value = initialHsv.v
  currentOpacity.value = initialHsv.a

  currentHue.value = tinycolor({ h: colorHue.value, s: 1, l: 0.5 })
}

const openEyeDropper = async () => {
  try {
    await open()
  } catch (error) {
    console.error('Error opening eyedropper:', error)
  }
}

watch(sRGBHex, (newColor) => {
  if (newColor) {
    setColor(newColor)
  }
})

const setColor = (newColor: string) => {
  const parsed = tinycolor(newColor)
  if (!parsed.isValid()) {
    revertKey.value++
    return
  }

  if (parsed.getAlpha() === 1 && currentOpacity.value < 1) {
    parsed.setAlpha(currentOpacity.value)
  }

  emit('colordown')
  currentColor.value = parsed.toHex8String()
  const initialHsv = parsed.toHsv()
  colorHue.value = initialHsv.h
  colorSaturation.value = initialHsv.s
  colorValue.value = initialHsv.v
  currentOpacity.value = initialHsv.a
  currentHue.value = tinycolor({ h: colorHue.value, s: 1, l: 0.5 })
  emit('colorup')

  revertKey.value++
}

function markHexTyped() {
  hexTyped.value = true
}

function applyTypedHex(event: Event) {
  if (hexTyped.value && event.target instanceof HTMLInputElement) {
    hexTyped.value = false
    setColor(event.target.value)
  }
}

function dropTypedHex(event: MouseEvent) {
  if (hexTyped.value && event.target instanceof Element && event.target.tagName !== 'INPUT') {
    hexTyped.value = false
    revertKey.value++
  }
}

const handleEnterKey = (event: KeyboardEvent) => {
  if (event.target instanceof HTMLElement) event.target.blur()
}

const getDisplayColor = () => {
  if (!currentColor.value) return ''
  return tinycolor(currentColor.value).toHexString().toUpperCase()
}

const handleClipboardCopy = () => {
  copyToClipboard(getDisplayColor())
}

const handleColorInputClick = (e: MouseEvent) => {
  if (e.target instanceof HTMLInputElement) e.target.select()
}

watch(
  () => currentColor.value,
  () => {
    syncCurrentColor()
  },
)
</script>
