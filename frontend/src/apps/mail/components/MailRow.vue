<template>
  <!-- No browser focus ring, whose top and bottom showed as stray lines once the list clipped its
       sides. Tab focus moves the keyboard's cursor instead (see onListFocusIn), whose bar marks it. -->
  <!-- On a phone the row swipes (see useRowSwipe): this box holds it in place, clips it as it goes,
       and shows what the swipe does behind it. The row's own attributes go on the row. -->
  <div ref="box" :class="{ 'relative overflow-x-clip': swipeEnabled }" :style="swiping.boxStyle">
    <!-- A tint of what the swipe does, deeper once letting go would do it. The icon and its
         word come in a fixed way off the row's edge, in the gap it leaves, and once all in stay in
         the middle of it: the middle of the row once it is out, while its space closes up. -->
    <!-- One per side (the key), and no fade: a drag that crosses over, or back over the threshold,
         shows the other colour at once, where a fade showed the shades between. -->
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
            // Mirrored on the right, so the icon is next to the row either way
            'flex-row-reverse': swiping.side === 'right',
            'scale-110': swiping.armed,
          }"
        >
          <component :is="swiping.shown.icon" class="size-5" />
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
          // The grey under a finger says a long press will pick the row. A tap picks it already
          // while selecting, or on the avatar, and the grey there blinked: on as the finger landed,
          // off as it lifted, then on again as the tap picked the row.
          '!bg-surface-gray-1': isSelected || (isTouching && !pressPicks),
          // A press that picks (while selecting, or on the avatar) toggles the row, and the row's own
          // grey says which way it went; the press grey on top of that flashed a deselected row darker
          // than it ends up. Taken from when the press began: deselecting the last row ends selecting
          // while the finger is still down. Nor while it is dragged sideways, which is no press.
          'max-sm:active:bg-surface-gray-2': !pressPicks && !swiping.side,
          // Moved off its place, it covers what it does behind it.
          'bg-surface-base': swiping.side,
          '!py-1': isFullWidth,
          // Under the pills, the room the eye sees above the first line's letters: the row's pt-1, half
          // of what its 19px line (text-base, 14px at 1.35) leaves of the h-8 it is centred in, and the
          // font's room above its capitals in that line, about 15px in all.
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
      <!-- Selection column: checkbox on desktop, sender avatar on mobile or where the list has no
		     bulk selection. Long-pressing the row anywhere selects it on touch. On a phone a selected
		     row keeps its avatar, with a tick on its bottom-right corner, so the sender stays in view;
		     elsewhere a check circle takes the avatar's place. -->
      <!-- max-sm:justify-start pins the avatar/checkbox to the row's 14px padding
		     axis; centered, the 40px column left them 2-4px "inside" it. -->
      <div
        v-if="showLeading"
        class="flex shrink-0 items-center justify-center max-sm:w-10 max-sm:justify-start"
        :class="isFullWidth ? 'h-8' : 'h-10 sm:-mt-1.5'"
      >
        <!-- Wide: a flex box, as the day headers' is, so the checkbox (an inline-flex) centres on the
           row's line rather than sitting on a text line's baseline, a few pixels above it. -->
        <div
          v-if="showCheckbox"
          class="checkbox-hitbox -m-3 cursor-pointer p-3"
          :class="{ flex: isFullWidth }"
          @click.stop.prevent="emit('setSelected', !isSelected)"
        >
          <Checkbox
            :model-value="isSelected"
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
          <Check class="text-ink-base m-auto h-5 w-5 stroke-[4px]" />
        </div>
        <div v-show="showAvatar" ref="avatarBox" class="relative">
          <Avatar
            :label="avatarLabel"
            :image="avatarImage"
            size="xl"
            class="hitbox max-sm:!h-10 max-sm:!w-10"
            @click.stop.prevent="emit('setSelected', !isSelected)"
          />
          <!-- Ringed in the selected row's own grey, so it reads as cut out of the avatar. -->
          <span
            v-if="isSelected"
            class="bg-surface-gray-10 absolute -bottom-px -right-px flex size-[18px] items-center justify-center rounded-full ring-[1.5px] ring-[color:var(--surface-gray-1)]"
          >
            <Check class="text-ink-base size-3 stroke-[3.5px]" />
          </span>
        </div>
      </div>

      <!-- The leading column set the row's height in the wide layout; without it (hideAvatar)
		     rows shrank to their text and no longer lined up with the day headers. Hold that
		     height here so the rhythm survives the column going away. -->
      <!-- min-w-0 rather than truncate here and on the preview line: each line truncates itself, the
         chips clip themselves (below), and clipping these too would cut the star's hit area down to
         the glyph. That area runs past the row's right edge, which the row itself clips, so the
         list can't scroll sideways. -->
      <div
        class="min-w-0 grow"
        :class="[
          pillsBelow
            ? // The first line exactly as a plain row's: sender, subject, preview, held to the leading
              // column's height so the checkbox and date line up with it. The pills go under the subject
              // and preview, a small gap below.
              'grid grid-cols-[theme(width.48)_auto_minmax(0,1fr)] grid-rows-[theme(height.8)_auto] items-center gap-x-3 gap-y-1'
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
            <span v-if="unread" class="min-h-2 min-w-2 rounded-full bg-blue-500" />
            <h3
              class="truncate text-[15px] !font-medium sm:text-base"
              :class="{ '!font-semibold': unread }"
            >
              <slot name="sender" />
            </h3>
            <slot name="badges" :is-hovered="isHovered" />
            <!-- The account keeps the sender company in both layouts. It stays affordable
					     in the sender column because only the odd accounts out are labelled, and
					     by their short names. -->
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
          <!-- Wherever the sender line is dropped, the dot it normally sits on comes down here. -->
          <span
            v-if="unread && !showSender"
            class="bg-blue-500 mr-1.5 inline-block h-2 w-2 shrink-0 rounded-full align-middle"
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

        <!-- Its own line under the subject, so the first line stays a plain row's. Here and in the
           stacked layout, chips that don't fit are cut off at the column's edge, short of the date
           and the star, and only sideways, so a chip's focus ring still shows. -->
        <div v-if="pillsBelow" class="col-span-2 col-start-2 -mt-1 flex min-w-0 overflow-x-clip">
          <slot name="extra" :is-full-width="isFullWidth" />
        </div>
        <!-- The wide line without pills has none to show (see hasExtra). Stacked, they get a block
           spaced inside as the column is, so its lines sit as they would without it, and hidden
           when there is nothing in it, so it adds no gap. -->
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
        <!-- As wide as what it shows: at rest the date and the star (and a pinned row's pin), so the
           preview runs up to it; hovered, the actions, and the preview, the row's one flexible part,
           ends its ellipsis sooner to make the room. The pills have a line of their own and the
           subject's column is fixed, so nothing else moves, and the right edge stays put. -->
        <MailDate v-if="!isHovered" :datetime format="list" />
        <slot name="trailing" :is-hovered="isHovered" />
      </div>

      <slot />
    </component>
  </div>
</template>

<script setup lang="ts">
import { Avatar, Checkbox } from 'frappe-ui'
import { Check } from 'lucide-vue-next'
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

// The shared skeleton of a row in the mail list: selection column, sender line with its date, subject,
// preview, and the trailing slot the star or chevron sits in. It owns the layout and nothing else —
// what goes in each slot is the caller's business.
//
// It exists because MailListItem and StackListItem must line up pixel-for-pixel while being different
// things (one is a link to a thread, the other a collapsed run of them). Holding the class strings in
// one place is what keeps them from drifting apart, which is exactly what happened when they didn't.
defineOptions({ inheritAttrs: false })

const {
  to,
  isSelected,
  selectable = true,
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
  // Renders the row as a link when set, and as a plain div when not — a thread opens, a stack expands.
  to?: RouteLocationRaw
  isSelected: boolean
  // When false the desktop checkbox gives way to the sender avatar (lists without bulk selection).
  selectable?: boolean
  // Drives the blue dot and the bolding of the sender and subject.
  unread?: boolean
  // Set on the members of an expanded stack: the stack row above them already names the sender, so
  // repeating it on every row is noise.
  hideSender?: boolean
  avatarLabel: string
  // The name of the row's checkbox: what ticking it selects, said in full, where the avatar has
  // only an initial.
  selectLabel: string
  avatarImage?: string
  datetime: string
  // The row stands in for a missing subject or preview: the placeholder is muted, as a hint
  // rather than words of the mail's own.
  subjectPlaceholder?: boolean
  previewPlaceholder?: boolean
  // Drops the sender avatar, and with it the whole leading column — the merged list is narrow
  // beside the pane, and the reclaimed width goes to sender and subject. Mobile keeps it.
  hideAvatar?: boolean
  // Mobile selection mode (a selection exists): rows swap avatars for checkboxes,
  // hide trailing actions, and a tap toggles selection instead of navigating.
  selectionMode?: boolean
  // Which account received the mail (merged lists), shown beside the sender.
  accountLabel?: string
  // The extra slot has something to show in the wide layout (attachments, folders, a draft's mark).
  hasExtra?: boolean
  // Whether the row can be dragged onto a folder. Off on touch, where the browser
  // gives HTML5 drag no events at all and a long press already means selection.
  draggable?: boolean
  // What a swipe each way does on a phone, if anything (see useRowSwipe).
  swipes?: Partial<Record<SwipeSide, RowSwipeAction>>
}>()

const emit = defineEmits<{
  setSelected: [selected: boolean]
  dragStart: [event: DragEvent]
  dragEnd: []
  swipe: [side: SwipeSide]
  // The pointer has rested on the row a moment: it is likely to be opened.
  hoverIntent: []
}>()

const { isMobile, isFullWidth, showCheckbox, showAvatar, showLeading } = useRowLayout(() => ({
  selectable,
  hideAvatar,
  isSelected,
}))

// Not while selecting, where a touch is for ticking rows.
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
// What shows behind a swiped row: a tint while the swipe is short of the threshold, a deeper one
// past it. frappe-ui's subtle Button fills, at rest and pressed. The icon and its word are the
// same grey on either: only the fill says which it is.
const TONES = {
  red: { idle: 'bg-surface-red-2 text-ink-gray-7', armed: 'bg-surface-red-4 text-ink-gray-9' },
  gray: { idle: 'bg-surface-gray-2 text-ink-gray-7', armed: 'bg-surface-gray-4 text-ink-gray-9' },
}
// The gap the row leaves on the side it goes, for what it does to stand in. It moves as the row
// does, on its way back or out too.
const EDGE_GAP = 16
const swipeContent = useTemplateRef<HTMLElement>('swipeContent')
const gapStyle = computed(() => {
  const { dx, settling } = rowSwipe.swipe
  // Next to the row until all of it is in, then in the middle of the space the row left: the whole
  // row's width once it is out. It grows from its centre, so growing never moves it.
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

// Where the row stands under the finger, and on its way back or out. Nothing at rest, as on a desktop.
const rowStyle = computed(() => {
  const { dx, settling } = rowSwipe.swipe
  if (!dx && !settling) return undefined
  return {
    transform: `translateX(${String(dx)}px)`,
    transition: settling ? `transform ${String(ROW_SWIPE_MS)}ms ease-out` : 'none',
  }
})

// Only a row with pills to move takes a second line; any other keeps the single wide line.
const pillsBelow = computed(() => isFullWidth.value && hasExtra)

const isHovered = ref(false)
// A pointer that rests this long on a row means it, where one passing over it on the way elsewhere
// doesn't: only then is its conversation read ahead.
const HOVER_INTENT_MS = 150
let hoverIntent: ReturnType<typeof setTimeout> | undefined
const onPointerOver = (over: boolean) => {
  isHovered.value = over
  clearTimeout(hoverIntent)
  if (over) hoverIntent = setTimeout(() => emit('hoverIntent'), HOVER_INTENT_MS)
}

/**
 * A row is a RouterLink, and dragging one of those hands the browser the URL as
 * text — a link dropped into the composer, or onto the desktop, rather than a
 * thread moved. Naming the payload ourselves replaces that; the id is set as
 * plain text so a drop anywhere else is harmless rather than a stray link.
 */
const onDragStart = (e: DragEvent) => {
  e.dataTransfer?.setData('text/plain', '')
  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
  emit('dragStart', e)
}

// In selection mode a row tap toggles membership; capture-phase so the
// RouterLink navigation never fires. Real buttons inside the row (the trailing
// star) are exempt and keep their own action.
const onRowClick = (e: MouseEvent) => {
  const checkedEventTarget = e.target
  if (!(checkedEventTarget instanceof Element)) return

  // A swipe that ended over the row opens nothing
  if (rowSwipe.wasDragged()) {
    e.preventDefault()
    e.stopPropagation()
    return
  }
  // The long press picked the row already. iOS still clicks as the finger lifts, which put it back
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
  emit('setSelected', !isSelected)
}

// A stack member's sender is worth dropping only in the stacked layout, where the sender owns a whole
// line and repeating the same name down a run costs a third of every row's height. Full-width keeps it:
// there the sender is a column, where a repeated value is cheap to skip past, and dropping it would
// leave each member's subject a different width — sending the preview column ragged and pulling the
// members out of line with the stack row above them.
const showSender = computed(() => !hideSender || isFullWidth.value)

// Touch selection: a long press anywhere on the row selects it, as long as the finger stays put (a
// drag is a scroll, not a press).
let touchStartX = 0
let touchStartY = 0
let touchMoved = false
let touchTimer: ReturnType<typeof setTimeout> | null = null
let longPressed = false

const isTouching = ref(false)
// Whether a tap on this press picks the row: while selecting, or on the avatar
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
    emit('setSelected', !isSelected)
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

// The row is an anchor, so a long press also summons the browser's link menu on top of the
// selection the row already handles. Suppress it for touch presses only — a desktop right-click
// keeps its menu. (iOS shows a callout instead of firing contextmenu; -webkit-touch-callout on
// the row covers that.)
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
