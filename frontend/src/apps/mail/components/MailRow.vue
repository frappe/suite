<template>
  <div ref="box" :class="{ 'relative overflow-x-clip': swipeEnabled }" :style="swiping.boxStyle">
    <div
      v-if="swiping.side && swiping.shown"
      :key="swiping.side"
      class="absolute inset-0"
      :class="TONES[swiping.shown.tone][swiping.armed ? 'armed' : 'idle']"
      aria-hidden="true"
    >
      <div
        class="absolute inset-y-0 flex items-center"
        :class="swiping.side === 'left' ? 'justify-start' : 'justify-end'"
        :style="gapStyle"
      >
        <div
          ref="swipeContent"
          class="flex items-center gap-1.5 whitespace-nowrap transition-transform duration-200 ease-out"
          :class="{
            'flex-row-reverse': swiping.side === 'right',
            'scale-110': swiping.armed,
          }"
        >
          <span :class="swiping.shown.icon" class="size-5" aria-hidden="true" />
          <span class="text-sm font-medium">{{ swiping.shown.label }}</span>
        </div>
      </div>
    </div>
    <component
      :is="to ? RouterLink : 'div'"
      :to="to"
      v-bind="$attrs"
      class="sm:hover:bg-surface-gray-1 group relative cursor-default select-none overflow-x-clip outline-none focus-visible:outline-none [-webkit-touch-callout:none]"
      :class="[
        ROW_BOX_CLASS,
        {
          '!bg-surface-gray-1': isSelected || (isTouching && !pressPicks),
          'max-sm:active:bg-surface-gray-2': !pressPicks && !swiping.side,
          'bg-surface-base': swiping.side,
          '!py-1': isFullWidth,
          '!pb-3.5': pillsBelow,
        },
      ]"
      :style="rowStyle"
      :draggable="draggable || undefined"
      @mouseenter="onPointerOver(true)"
      @mouseleave="onPointerOver(false)"
      @touchstart="onTouchStart"
      @touchmove="rowSwipe.onTouchMove"
      @touchend="onTouchEnd"
      @touchcancel="onTouchCancel"
      @contextmenu="onContextMenu"
      @click.capture="onRowClick"
      @dragstart="onDragStart"
      @dragend="emit('dragEnd')"
    >
      <div
        v-if="showLeading"
        class="flex shrink-0 items-center justify-center max-sm:w-10 max-sm:justify-start"
        :class="isFullWidth ? 'h-8' : 'h-10 sm:-mt-1.5'"
      >
        <div
          v-if="showCheckbox"
          class="checkbox-hitbox -m-3 p-3"
          :class="{ flex: isFullWidth, 'cursor-pointer': !locked }"
          @click.stop.prevent="pick(!isSelected)"
        >
          <Checkbox
            :model-value="isSelected"
            :disabled="locked"
            size="md"
            class="pointer-events-none"
            :aria-label="selectLabel"
          />
        </div>
        <div
          v-else-if="isSelected && !isMobile"
          class="bg-surface-gray-10 hitbox flex h-8 w-8 shrink-0 rounded-full"
          @click.stop.prevent="emit('setSelected', false)"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-linecap="round"
            stroke-linejoin="round"
            class="text-ink-base m-auto h-5 w-5 stroke-[4px]"
            aria-hidden="true"
          >
            <path d="M20 6 9 17l-5-5" />
          </svg>
        </div>
        <div v-show="showAvatar" ref="avatarBox" class="relative">
          <Avatar
            :label="avatarLabel"
            :image="avatarImage"
            size="xl"
            class="hitbox max-sm:!h-10 max-sm:!w-10"
            @click.stop.prevent="pick(!isSelected)"
          />
          <span
            v-if="isSelected"
            class="bg-surface-gray-10 absolute -bottom-px -right-px flex size-4.5 items-center justify-center rounded-full ring-[1.5px] ring-[color:var(--surface-gray-1)]"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-linecap="round"
              stroke-linejoin="round"
              class="text-ink-base size-3 stroke-[3.5px]"
              aria-hidden="true"
            >
              <path d="M20 6 9 17l-5-5" />
            </svg>
          </span>
        </div>
      </div>

      <div
        class="min-w-0 grow"
        :class="[
          pillsBelow
            ? 'grid grid-cols-[theme(width.48)_auto_minmax(0,1fr)] grid-rows-[theme(height.8)_auto] items-center gap-x-3 gap-y-1'
            : isFullWidth
              ? 'flex items-center space-x-3'
              : 'space-y-1 sm:space-y-0.5',
          { 'min-h-8': isFullWidth && !showLeading },
        ]"
      >
        <div
          v-if="showSender"
          class="flex items-center"
          :class="isFullWidth ? 'w-48 shrink-0' : 'justify-between'"
        >
          <div
            class="mr-2 flex items-center space-x-1.5 truncate"
            :class="{ 'mt-0.5': !isFullWidth }"
          >
            <span v-if="unread" class="min-h-2 min-w-2 rounded-full bg-surface-blue-6" />
            <h3
              class="truncate text-[15px] !font-medium sm:text-base"
              :class="{ '!font-semibold': unread }"
            >
              <slot name="sender" />
            </h3>
            <slot name="badges" :is-hovered="isHovered" />
            <div
              v-if="accountLabel"
              class="text-ink-blue-6 flex shrink-0 items-center gap-1 text-xs"
            >
              <span aria-hidden="true">·</span>
              <span>{{ __('in {0}', [accountLabel]) }}</span>
            </div>
          </div>
          <MailDate v-if="!isFullWidth" :datetime format="list" />
        </div>

        <h4
          class="truncate text-sm !leading-[1.5]"
          :class="{
            'text-ink-gray-5': subjectPlaceholder,
            '!text-base': isFullWidth,
            '!font-semibold': unread,
          }"
        >
          <span
            v-if="unread && !showSender"
            class="bg-surface-blue-6 mr-1.5 inline-block h-2 w-2 shrink-0 rounded-full align-middle"
          />
          <slot name="subject" />
        </h4>

        <div
          class="flex min-w-0 items-center justify-between"
          :class="{ 'flex-1 !text-base': isFullWidth }"
        >
          <h5
            class="truncate text-sm !leading-[1.5]"
            :class="[
              previewPlaceholder ? 'text-ink-gray-4' : 'text-ink-gray-5',
              { '!text-base': isFullWidth },
            ]"
          >
            <slot name="preview" />
          </h5>

          <div v-if="!isFullWidth" class="ml-3.5 flex items-center gap-3.5">
            <slot name="trailing" :is-hovered="isHovered" />
          </div>
        </div>

        <div v-if="pillsBelow" class="col-span-2 col-start-2 -mt-1 flex min-w-0 overflow-x-clip">
          <slot name="extra" :is-full-width="isFullWidth" />
        </div>
        <div
          v-else-if="!isFullWidth"
          class="min-w-0 space-y-1 overflow-x-clip empty:hidden sm:space-y-0.5"
        >
          <slot name="extra" :is-full-width="isFullWidth" />
        </div>
      </div>

      <div
        v-if="isFullWidth"
        class="flex shrink-0 items-center justify-end gap-4"
        :class="{ 'h-8 self-start': pillsBelow }"
      >
        <MailDate v-if="!isHovered" :datetime format="list" />
        <slot name="trailing" :is-hovered="isHovered" />
      </div>

      <slot />
    </component>
  </div>
</template>

<script setup lang="ts">
import { Avatar, Checkbox } from 'frappe-ui'
import { computed, reactive, ref, useTemplateRef } from 'vue'
import { RouterLink, type RouteLocationRaw } from 'vue-router'

import MailDate from '@/apps/mail/components/MailDate.vue'
import { useRowLayout } from '@/apps/mail/composables/useRowLayout'
import {
  ROW_SWIPE_MS,
  useRowSwipe,
  type RowSwipeAction,
  type SwipeSide,
} from '@/apps/mail/composables/useRowSwipe'
import { ROW_BOX_CLASS } from '@/apps/mail/constants'

defineOptions({ inheritAttrs: false })

const {
  to,
  isSelected,
  selectable = true,
  locked = false,
  unread = false,
  hideSender = false,
  avatarLabel,
  selectLabel,
  avatarImage,
  datetime,
  subjectPlaceholder = false,
  previewPlaceholder = false,
  selectionMode = false,
  hideAvatar = false,
  accountLabel,
  hasExtra = false,
  swipes,
} = defineProps<{
  to?: RouteLocationRaw
  isSelected: boolean
  selectable?: boolean
  locked?: boolean
  unread?: boolean
  hideSender?: boolean
  avatarLabel: string
  selectLabel: string
  avatarImage?: string
  datetime: string
  subjectPlaceholder?: boolean
  previewPlaceholder?: boolean
  hideAvatar?: boolean
  selectionMode?: boolean
  accountLabel?: string
  hasExtra?: boolean
  draggable?: boolean
  swipes?: Partial<Record<SwipeSide, RowSwipeAction>>
}>()

const emit = defineEmits<{
  setSelected: [selected: boolean]
  dragStart: [event: DragEvent]
  dragEnd: []
  swipe: [side: SwipeSide]
  hoverIntent: []
}>()

const { isMobile, isFullWidth, showCheckbox, showAvatar, showLeading } = useRowLayout(() => ({
  selectable,
  hideAvatar,
  isSelected,
}))

const swipeEnabled = computed(
  () => isMobile.value && !selectionMode && !!(swipes?.left || swipes?.right),
)
const rowSwipe = useRowSwipe({
  el: useTemplateRef<HTMLElement>('box'),
  enabled: () => swipeEnabled.value,
  action: (side) => swipes?.[side],
  commit: (side) => emit('swipe', side),
})
const swiping = reactive({
  side: rowSwipe.side,
  shown: rowSwipe.shown,
  armed: rowSwipe.armed,
  boxStyle: rowSwipe.boxStyle,
})
const TONES = {
  red: { idle: 'bg-surface-red-2 text-ink-gray-7', armed: 'bg-surface-red-4 text-ink-gray-9' },
  gray: { idle: 'bg-surface-gray-2 text-ink-gray-7', armed: 'bg-surface-gray-4 text-ink-gray-9' },
}
const EDGE_GAP = 16
const swipeContent = useTemplateRef<HTMLElement>('swipeContent')
const gapStyle = computed(() => {
  const { dx, settling } = rowSwipe.swipe
  const middle = (Math.abs(dx) - (swipeContent.value?.offsetWidth ?? 0)) / 2
  const left = swiping.side === 'left'
  return {
    [left ? 'right' : 'left']: 0,
    width: `${String(Math.abs(dx))}px`,
    [left ? 'paddingLeft' : 'paddingRight']: `${String(Math.max(EDGE_GAP, middle))}px`,
    transition: settling
      ? `width ${String(ROW_SWIPE_MS)}ms ease-out, padding ${String(ROW_SWIPE_MS)}ms ease-out`
      : 'none',
  }
})

const rowStyle = computed(() => {
  const { dx, settling } = rowSwipe.swipe
  if (!dx && !settling) return undefined
  return {
    transform: `translateX(${String(dx)}px)`,
    transition: settling ? `transform ${String(ROW_SWIPE_MS)}ms ease-out` : 'none',
  }
})

const pillsBelow = computed(() => isFullWidth.value && hasExtra)

const isHovered = ref(false)
const HOVER_INTENT_MS = 150
let hoverIntent: ReturnType<typeof setTimeout> | undefined
const onPointerOver = (over: boolean) => {
  isHovered.value = over
  clearTimeout(hoverIntent)
  if (over) hoverIntent = setTimeout(() => emit('hoverIntent'), HOVER_INTENT_MS)
}

const onDragStart = (e: DragEvent) => {
  e.dataTransfer?.setData('text/plain', '')
  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
  emit('dragStart', e)
}

const onRowClick = (e: MouseEvent) => {
  const checkedEventTarget = e.target
  if (!(checkedEventTarget instanceof Element)) return

  if (rowSwipe.wasDragged()) {
    e.preventDefault()
    e.stopPropagation()
    return
  }
  if (longPressed) {
    longPressed = false
    e.preventDefault()
    e.stopPropagation()
    return
  }
  if (!selectionMode) return
  if (checkedEventTarget.closest('button')) return
  e.preventDefault()
  e.stopPropagation()
  pick(!isSelected)
}

const pick = (selected: boolean) => {
  if (!locked || !selected) emit('setSelected', selected)
}

const showSender = computed(() => !hideSender || isFullWidth.value)

let touchStartX = 0
let touchStartY = 0
let touchMoved = false
let touchTimer: ReturnType<typeof setTimeout> | null = null
let longPressed = false

const isTouching = ref(false)
const pressPicks = ref(false)
const avatarBox = useTemplateRef<HTMLElement>('avatarBox')

const onTouchStart = (e: TouchEvent) => {
  rowSwipe.onTouchStart(e)
  touchMoved = false
  longPressed = false
  pressPicks.value =
    selectionMode || (e.target instanceof Node && !!avatarBox.value?.contains(e.target))
  touchStartX = e.touches[0].clientX
  touchStartY = e.touches[0].clientY
  isTouching.value = true
  document.addEventListener('touchmove', onTouchMove, { passive: true })

  touchTimer = setTimeout(() => {
    if (touchMoved) return
    longPressed = true
    pick(!isSelected)
  }, 450)
}

const clearTouchTimer = () => {
  isTouching.value = false
  document.removeEventListener('touchmove', onTouchMove)

  if (touchTimer) {
    clearTimeout(touchTimer)
    touchTimer = null
  }
}

const onTouchEnd = (e: TouchEvent) => {
  clearTouchTimer()
  rowSwipe.onTouchEnd(e)
}

const onTouchCancel = () => {
  clearTouchTimer()
  rowSwipe.onTouchCancel()
}

const onContextMenu = (e: Event) => {
  if (isTouching.value) e.preventDefault()
}

const onTouchMove = (e: TouchEvent) => {
  const touch = e.touches[0]
  const dx = Math.abs(touch.clientX - touchStartX)
  const dy = Math.abs(touch.clientY - touchStartY)
  if (dx > 10 || dy > 10) {
    touchMoved = true
    clearTouchTimer()
  }
}
</script>

<style scoped>
.hitbox {
  @apply relative after:absolute after:-inset-2 after:content-[''];
}

.checkbox-hitbox:hover :deep(input[type='checkbox']) {
  @apply shadow-sm;
  border-color: var(--outline-gray-7);
}
</style>
