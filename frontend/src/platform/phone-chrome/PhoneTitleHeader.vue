<template>
  <!-- A phone app's title row (Mail's folders, Search and Settings; Calendar's Settings): a
	     semibold title, an optional back button, and the actions slot on the right. With
	     `menuArea` the title and a chevron are one button that opens that area's sidebar sheet (a
	     Mail folder's name opens the folders, as the folder tab in Mail's bottom bar does); with
	     `menu` the button is the page's own (Calendar's period opens its date picker). The name
	     starts 16px in, over the filter chips. Without a leading button the title gets pl-3 (4px row + 12px) to start
	     16px in as well; with one, the button's own inset provides the offset. -->
  <!-- A flat h-14 (56px), not a min-height and no vertical padding: the row is the same
	     height in every view and `items-center` centres against the whole of it. Anything
	     taller than 56px in the actions slot would overflow rather than grow the row —
	     which is the trade that keeps the four views level. -->
  <div class="flex h-14 items-center gap-1 px-1">
    <template v-if="menuArea || menu">
      <!-- With `navArea`, a ☰ before the title opens that area's sidebar sheet, for a page whose
           title opens something else (Calendar's date picker). -->
      <button
        v-if="navArea"
        type="button"
        aria-haspopup="dialog"
        :aria-label="__('Menu')"
        :class="ICON_SLOT"
        @click="openAreaSidebar(navArea)"
      >
        <Menu class="size-5" />
      </button>
      <button
        type="button"
        aria-haspopup="dialog"
        :aria-label="menuLabel"
        class="touch-target flex h-10 min-w-0 items-center gap-1 pr-2 transition-opacity active:opacity-60"
        :class="navArea ? 'ml-1' : 'ml-3'"
        @click="menuArea ? openAreaSidebar(menuArea) : emit('menu')"
      >
        <span :class="[TITLE, 'text-3xl']"
          ><slot name="title">{{ title }}</slot></span
        >
        <!-- Sized by class: lucide-vue-next's `lucide-<name>` class collides with frappe-ui's
             mask rule, which overrides the size prop. -->
        <ChevronDown class="text-ink-gray-5 size-5 shrink-0" />
      </button>
      <div class="flex-1" />
    </template>
    <!-- The back arrow stands where the ☰ does, at its size. The title is the page's, at the
         folder name's size, so a category reads as a page like its Inbox and not as the small
         back link a thread opens under. `compact` is for a bar whose title only names where
         back leads. -->
    <div v-else class="flex min-w-0 flex-1 items-center" :class="{ 'pl-3': !withBack }">
      <button v-if="withBack" :aria-label="__('Back')" :class="ICON_SLOT" @click="emit('back')">
        <ChevronLeft class="size-5" />
      </button>
      <span :class="[TITLE, compact ? 'text-xl' : 'text-3xl']">{{ title }}</span>
    </div>
    <slot name="actions" />
  </div>
</template>

<script setup lang="ts">
import { ChevronDown, ChevronLeft, Menu } from 'lucide-vue-next'

import { openAreaSidebar } from '@/platform/area-sidebar'
import { translate as __ } from '@/platform/translation'

defineProps<{
  title: string
  /** The area whose sidebar sheet the title opens. */
  menuArea?: string
  /** The title opens something of the page's own (`menu`). */
  menu?: boolean
  /** The title button's name, where the title alone does not say what it opens. */
  menuLabel?: string
  /** The area whose sidebar sheet a ☰ before the title opens. */
  navArea?: string
  withBack?: boolean
  compact?: boolean
}>()

const emit = defineEmits<{ back: []; menu: [] }>()

/** The round 40px hit area of the row's leading icon. */
const ICON_SLOT =
  'touch-target text-ink-gray-6 active:bg-surface-gray-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-full'
const TITLE = 'text-ink-gray-8 truncate !font-semibold tracking-[-0.01em]'
</script>
