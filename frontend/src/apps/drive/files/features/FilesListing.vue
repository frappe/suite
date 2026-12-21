<template>
  <div
    ref="listing"
    class="relative pt-3 [overflow-anchor:none]"
    tabindex="-1"
    @focusin="focus.onFocusin"
    @keydown="onKeydown"
    @pointerdown="onPointerdown"
    @contextmenu="onContextMenu"
  >
    <div v-if="isBlank" aria-busy="true" />
    <LoadFailed
      v-else-if="!loading && query.status === 'error' && !query.rows.length"
      :title="__('Could not load files')"
      :retry="() => query.refetch()"
    />
    <div
      v-else-if="!loading && !query.rows.length"
      class="flex flex-col items-center justify-center gap-2 py-16 text-center"
      :class="emptyFades && FADE_IN"
    >
      <span
        :class="[emptyIcon ?? 'lucide-folder-open', 'size-6 text-ink-gray-4']"
        aria-hidden="true"
      />
      <p class="text-base text-ink-gray-5">{{ emptyTitle }}</p>
      <p class="text-p-sm text-ink-gray-5">{{ emptyDescription }}</p>
      <slot name="empty-action" />
    </div>

    <template v-else-if="presentation.view === 'list'">
      <List
        :columns="columnTracks"
        :row-height="40"
        class="-mx-3 list-row-px-3"
        :class="[loading && FADE_IN, 'md:list-gap-6']"
        :aria-busy="loading || undefined"
        role="grid"
        aria-multiselectable="true"
      >
        <ListHeader>
          <div class="flex min-w-0 items-center">
            <span
              v-if="selectionMode || checkboxOnHover"
              role="checkbox"
              :aria-checked="allSelected ? 'true' : someSelected ? 'mixed' : 'false'"
              :aria-label="__('Select all')"
              tabindex="0"
              class="mr-2 flex size-4 shrink-0 cursor-pointer items-center rounded-1 focus-visible:focus-ring"
              @click="toggleAll"
              @keydown.enter.prevent="toggleAll"
              @keydown.space.prevent="toggleAll"
            >
              <Checkbox
                :model-value="allSelected"
                :indeterminate="someSelected"
                tabindex="-1"
                aria-hidden="true"
                class="pointer-events-none [&_input]:mt-0"
              />
            </span>
            <component :is="headerCell" v-bind="headerProps('title')">{{ __('Name') }}</component>
          </div>
          <ListHeaderCell
            v-if="shows('access')"
            class="text-sm-medium text-ink-gray-5"
            :class="columnClass('access')"
            >{{ __('Access') }}</ListHeaderCell
          >
          <component
            :is="headerCell"
            v-if="shows('kind')"
            :class="columnClass('kind')"
            v-bind="headerProps('kind')"
            >{{ __('Type') }}</component
          >
          <component
            :is="headerCell"
            v-if="shows('owner')"
            :class="columnClass('owner')"
            v-bind="headerProps('owner')"
            >{{ __('Owner') }}</component
          >
          <component
            :is="headerCell"
            v-if="shows('size')"
            :class="columnClass('size')"
            v-bind="headerProps('size', 'end')"
            >{{ __('Size') }}</component
          >
          <component
            :is="headerCell"
            v-if="shows('modified')"
            :class="columnClass('modified')"
            v-bind="headerProps('modified', 'end')"
            :aria-sort="byTrashed ? 'descending' : undefined"
          >
            <template v-if="byTrashed" #prefix
              ><span class="lucide-arrow-down block size-3.5" aria-hidden="true"
            /></template>
            {{ dateLabel }}
          </component>
          <ListHeaderCell
            ><span class="sr-only">{{ __('Actions') }}</span></ListHeaderCell
          >
        </ListHeader>
        <ListSkeletonRows v-if="loading" :cells="skeletonCells()" />
        <template v-else>
          <ListRow
            v-for="(row, index) in rows"
            :key="row.name"
            :value="row.name"
            :tabindex="stopIndex(row)"
            :aria-selected="isSelected(row)"
            :data-node="row.name"
            :data-listing-item="row.name"
            :data-drop-target="drag && row.kind === 'folder' ? row.name : undefined"
            :class="[
              'select-none',
              FOCUS_RING_INSIDE_ROW,
              runClasses(index),
              checkboxOnHover && 'group/row',
              flashClasses(row),
              dragClasses(row, DROP_ROW),
            ]"
            v-bind="rowDrop?.(row) ?? {}"
            @click="onRowClick($event, row)"
            @dblclick="$emit('open', row)"
            @pointerdown="startLongPress($event, row)"
            @pointerup="cancelLongPress"
            @pointercancel="cancelLongPress"
          >
            <ListCell>
              <span class="group/name flex min-w-0 items-center">
                <span
                  v-if="selectionMode || checkboxOnHover"
                  role="checkbox"
                  :aria-checked="isSelected(row)"
                  :aria-label="__('Select {0}', [String(row.title)])"
                  tabindex="-1"
                  class="mr-2 size-4 shrink-0 items-center rounded-1 focus-visible:focus-ring"
                  :class="
                    selectionMode
                      ? 'flex'
                      : ['relative hidden before:absolute before:-inset-2', rowCheckboxShows]
                  "
                  @click="onCheckboxClick($event, row)"
                  @keydown.enter.prevent.stop="$emit('select', row, $event.shiftKey)"
                  @keydown.space.prevent.stop="$emit('select', row, $event.shiftKey)"
                >
                  <Checkbox
                    :model-value="isSelected(row)"
                    tabindex="-1"
                    aria-hidden="true"
                    class="pointer-events-none [&_input]:mt-0"
                  />
                </span>
                <span
                  v-if="!selectionMode"
                  class="mr-2 size-4 shrink-0"
                  :class="[nodeIcon(row), nodeIconTint(row), checkboxOnHover && rowIconHides]"
                  :data-drag-handle="drag ? '' : undefined"
                  aria-hidden="true"
                />
                <component
                  :is="nameLink(row) ? 'a' : 'span'"
                  class="min-w-0 truncate text-base text-ink-gray-8"
                  :title="row.title"
                  :data-drag-handle="drag ? '' : undefined"
                  v-bind="nameLink(row)"
                  >{{ row.title }}</component
                >
              </span>
              <StarredIcon v-if="row.favourite" class="ml-1.5 size-3.5 shrink-0" />
              <span v-if="showBreadcrumbs" class="ml-2 truncate text-p-sm text-ink-gray-5">{{
                breadcrumbText(row)
              }}</span>
            </ListCell>
            <ListCell v-if="shows('access')" :class="columnClass('access')">
              <span
                v-if="row.audience"
                class="flex min-w-0 items-center gap-1.5 text-base text-ink-gray-7"
                :class="canShare?.(row) && !selectionMode && 'cursor-pointer hover:text-ink-gray-9'"
                @click="onAccessClick($event, row)"
                @dblclick="onAccessDblclick($event, row)"
              >
                <span
                  :class="[audienceIcon(row.audience), 'size-4 shrink-0 text-ink-gray-5']"
                  aria-hidden="true"
                />
                <span class="truncate">{{ audienceLabel(row.audience) }}</span>
              </span>
            </ListCell>
            <ListCell v-if="shows('kind')" :class="columnClass('kind')"
              ><span class="truncate text-base text-ink-gray-7">{{
                typeLabel(row)
              }}</span></ListCell
            >
            <ListCell v-if="shows('owner')" :class="columnClass('owner')">
              <Avatar
                size="xs"
                :image="row.owner.user_image ?? undefined"
                :label="row.owner.full_name"
                class="mr-2 shrink-0"
              />
              <span class="truncate text-base text-ink-gray-7">{{ row.owner.full_name }}</span>
            </ListCell>
            <ListCell v-if="shows('size')" class="justify-end" :class="columnClass('size')"
              ><span class="truncate text-base text-ink-gray-5 tabular-nums">{{
                rowSize(row)
              }}</span></ListCell
            >
            <ListCell v-if="shows('modified')" class="justify-end" :class="columnClass('modified')"
              ><span class="truncate text-base text-ink-gray-5">{{ rowDate(row) }}</span></ListCell
            >
            <ListCell class="justify-end">
              <Dropdown :options="menuOptions(row)" align="end">
                <Button
                  icon="lucide-ellipsis"
                  variant="ghost"
                  :aria-label="__('Actions for {0}', [String(row.title)])"
                  :tabindex="stopIndex(row)"
                  @click.stop
                />
              </Dropdown>
            </ListCell>
          </ListRow>
        </template>
      </List>
    </template>

    <template v-else>
      <section v-if="loading" aria-busy="true" :class="FADE_IN">
        <div
          class="grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] sm:gap-3"
          aria-hidden="true"
        >
          <div
            v-for="(width, index) in SKELETON_CARD_NAMES"
            :key="index"
            class="flex aspect-[1.7] flex-col items-start justify-between gap-3 rounded-5 border border-outline-gray-1 bg-surface-elevation-1 p-3"
          >
            <Skeleton class="size-4.5 rounded-1" :class="SKELETON_BAR" />
            <span class="flex h-8 w-full items-start pt-1.5">
              <Skeleton class="h-2 max-w-full rounded-full" :class="[SKELETON_BAR, width]" />
            </span>
          </div>
        </div>
      </section>
      <section v-else>
        <div
          class="grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] sm:gap-3"
          role="list"
        >
          <div
            v-for="row in rows"
            :key="row.name"
            role="listitem"
            class="flex min-w-0"
            :data-listing-item="row.name"
            :data-drop-target="drag && row.kind === 'folder' ? row.name : undefined"
            v-bind="rowDrop?.(row) ?? {}"
          >
            <FileCard
              :node="row"
              :meta="cardMeta(row)"
              :selected="isHighlighted(row)"
              :icon-class="cardIconClass"
              :title-link="nameLink(row)"
              :class="[flashClasses(row), dragClasses(row, DROP_CARD)]"
              :data-drag-handle="drag ? '' : undefined"
              :data-node="row.name"
              :tabindex="stopIndex(row)"
              @click="onRowClick($event, row)"
              @dblclick="$emit('open', row)"
              @pointerdown="startLongPress($event, row)"
              @pointerup="cancelLongPress"
              @pointercancel="cancelLongPress"
              @preview-error="$emit('preview-error', row)"
            >
              <template v-if="showBreadcrumbs" #meta>
                <span class="lucide-folder size-3 shrink-0" aria-hidden="true" />
                <span class="truncate" :title="breadcrumbText(row)">{{ folderOf(row) }}</span>
              </template>
              <span v-if="isSelected(row)" class="sr-only">{{ __('Selected') }}</span>
              <template #actions="{ onImage }">
                <span
                  v-if="selectionMode || checkboxOnHover"
                  role="checkbox"
                  :aria-checked="isSelected(row)"
                  :aria-label="__('Select {0}', [String(row.title)])"
                  tabindex="-1"
                  data-card-checkbox
                  class="absolute start-3 top-3 flex size-5 cursor-pointer items-center justify-center before:absolute before:-inset-2"
                  :class="[
                    !selectionMode && cardCheckboxShows,
                    onImage && 'drop-shadow-[0_1px_2px_rgb(0_0_0/0.4)]',
                  ]"
                  @click="onCheckboxClick($event, row)"
                >
                  <Checkbox
                    :model-value="isSelected(row)"
                    tabindex="-1"
                    aria-hidden="true"
                    class="pointer-events-none [&_input]:mt-0"
                  />
                </span>
                <Dropdown v-if="!selectionMode" :options="menuOptions(row)" align="end">
                  <Button
                    class="absolute end-2 top-2 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/card:opacity-100 [@media(hover:hover)]:group-focus-within/card:opacity-100 [@media(hover:hover)]:data-[state=open]:opacity-100"
                    :class="[
                      onImage && '!bg-black/30 !text-white backdrop-blur-sm hover:!bg-black/50',
                      isHighlighted(row) && '[@media(hover:hover)]:opacity-100',
                    ]"
                    icon="lucide-ellipsis"
                    variant="ghost"
                    :aria-label="__('Actions for {0}', [String(row.title)])"
                    :tabindex="stopIndex(row)"
                    @click.stop
                  />
                </Dropdown>
              </template>
            </FileCard>
          </div>
        </div>
      </section>
    </template>

    <LoadFailed
      v-if="query.rows.length && (query.status === 'error' || (query.hasNext && query.error))"
      variant="section"
      class="mt-3"
      :title="__('Could not load files')"
      :retry="loadMore"
      :retry-disabled="query.isFetching"
    />
    <div ref="sentinel" class="flex min-h-12 items-center justify-center py-3">
      <LoadingIndicator v-if="query.isFetchingNext" />
    </div>
    <div
      v-if="marqueeBox"
      class="pointer-events-none absolute z-10 rounded-2 border border-outline-blue-3 bg-surface-blue-2/50"
      :style="{
        left: `${marqueeBox.left}px`,
        top: `${marqueeBox.top}px`,
        width: `${marqueeBox.right - marqueeBox.left}px`,
        height: `${marqueeBox.bottom - marqueeBox.top}px`,
      }"
      aria-hidden="true"
    />
    <div
      ref="ruler"
      class="pointer-events-none invisible absolute left-0 top-0 text-base"
      aria-hidden="true"
    >
      <div v-for="(labels, column) in rulerLabels" :key="column" :data-column="column">
        <span v-for="label in labels" :key="label" class="block w-max">{{ label }}</span>
      </div>
    </div>
    <DragMoveLayer v-if="drag" :drag="drag" />
  </div>
</template>

<script setup lang="ts">
import { useMediaQuery } from '@vueuse/core'
import { Avatar, Button, Checkbox, LoadingIndicator, Skeleton, type DropdownItem } from 'frappe-ui'
import {
  List,
  ListCell,
  ListHeader,
  ListHeaderCell,
  ListHeaderCellSort,
  ListRow,
} from 'frappe-ui/list'
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  watch,
  type AnchorHTMLAttributes,
} from 'vue'

import type { InfiniteQueryState } from '@/api'
import type { DriveAudience, DriveNode } from '@/apps/drive/client/types'
import { formatBytes, formatModified } from '@/apps/drive/files/internal/format'
import { nodeIcon, nodeIconTint, useNodeTypeLabel } from '@/apps/drive/files/internal/icons'
import { useLocationTitle } from '@/apps/drive/files/internal/locations'
import StarredIcon from '@/apps/drive/files/internal/StarredIcon.vue'
import { Dropdown } from '@/platform/feedback'
import { LoadFailed } from '@/platform/load-failed'
import { useSession } from '@/platform/session'
import { translate as __ } from '@/platform/translation'
import { useWorkspace } from '@/platform/workspace'

import DragMoveLayer from './DragMoveLayer.vue'
import FileCard from './FileCard.vue'
import type { MeasuredColumn } from './listColumns'
import { loadUntilVisible } from './listingWindows'
import { SKELETON_BAR, useSkeletonDelay, type SkeletonCell } from './listSkeleton'
import ListSkeletonRows from './ListSkeletonRows.vue'
import { isNewTabKey, watchNewTabKey } from './newTabKey'
import type { FilesColumn, FilesDateColumn, FilesSort, PresentationState } from './presentation'
import type { DropHandlers } from './uploads/drop'
import type { DragMove } from './useDragMove'
import { useListColumns } from './useListColumns'
import { useListingFocus } from './useListingFocus'
import { LISTING_ITEM, useMarquee } from './useMarquee'

const props = defineProps<{
  query: InfiniteQueryState<DriveNode>
  presentation: PresentationState
  selection: string[]
  selectionMode: boolean
  emptyTitle: string
  emptyDescription: string
  emptyIcon?: string
  showBreadcrumbs?: boolean
  sortable?: boolean
  menuOptions: (node: DriveNode) => DropdownItem[]
  rowDrop?: (node: DriveNode) => DropHandlers | null
  menuTarget?: string | null
  dateColumn?: FilesDateColumn
  drag?: DragMove
  canShare?: (node: DriveNode) => boolean
  nodeHref?: (node: DriveNode) => string | undefined
}>()
const emit = defineEmits<{
  'update:selection': [value: string[]]
  sort: [column: FilesSort]
  open: [node: DriveNode]
  select: [node: DriveNode, range: boolean]
  menu: [node: DriveNode | null, event: MouseEvent]
  'preview-error': [node: DriveNode]
  extend: [from: DriveNode, to: DriveNode]
  share: [node: DriveNode]
}>()
const listing = ref<HTMLElement | null>(null)
const sentinel = ref<HTMLElement | null>(null)
const sentinelVisible = ref(false)
let observer: IntersectionObserver | null = null
let longPress: ReturnType<typeof setTimeout> | null = null
let longPressFired = false
let touchPress = false
const session = useSession()
const { workspaceName } = useWorkspace()
const locationTitle = useLocationTitle()
const typeLabel = useNodeTypeLabel()
const { box: marqueeBox, onPointerdown: startMarquee } = useMarquee({
  area: listing,
  selection: () => props.selection,
  select: (ids) => emit('update:selection', ids),
  onStart() {
    cancelLongPress()
    longPressFired = false
  },
  onEmptyClick() {
    if (props.selection.length) emit('update:selection', [])
  },
})
const focus = useListingFocus({
  root: listing,
  rows: () => props.query.rows,
  selection: () => props.selection,
  grid: () => props.presentation.view === 'grid',
  extend: (from, to) => emit('extend', from, to),
})
async function reveal(id: string, { highlight = false } = {}): Promise<boolean> {
  const has = () => props.query.rows.some((row) => row.name === id)
  for (let windows = 0; !has() && props.query.hasNext && windows < 10; windows++) {
    await props.query.fetchNext()
    if (props.query.error) break
  }
  await nextTick()
  const found = focus.focusRow(id, { reveal: true })
  if (found && highlight) startFlash(id)
  return found
}
const FLASH_MS = 1500
const FLASH_FADE_MS = 700
const flash = ref<{ id: string; fading: boolean } | null>(null)
let flashTimer: ReturnType<typeof setTimeout> | undefined
function startFlash(id: string) {
  clearTimeout(flashTimer)
  flash.value = { id, fading: false }
  flashTimer = setTimeout(() => {
    flash.value = { id, fading: true }
    flashTimer = setTimeout(() => (flash.value = null), FLASH_FADE_MS)
  }, FLASH_MS)
}
onBeforeUnmount(() => clearTimeout(flashTimer))
function flashClasses(row: DriveNode) {
  if (flash.value?.id !== row.name) return undefined
  return [
    'transition-colors duration-700 motion-reduce:transition-none',
    !flash.value.fading && '!bg-surface-blue-1',
  ]
}
defineExpose({ focusRow: focus.focusRow, focusedRow: focus.focusedRow, reveal })
const checkboxOnHover = useMediaQuery('(hover: hover) and (pointer: fine)')
const rowCheckboxShows = 'group-hover/name:flex group-focus-visible/row:flex'
const rowIconHides = 'group-hover/name:hidden group-focus-visible/row:hidden'
const cardCheckboxShows =
  'opacity-0 hover:opacity-100 group-has-[[data-card-title]:hover]/card:opacity-100 group-has-[:focus-visible]/card:opacity-100'
const cardIconClass = computed(() => {
  if (props.selectionMode) return 'invisible'
  if (!checkboxOnHover.value) return undefined
  return 'group-has-[[data-card-checkbox]:hover]/card:invisible group-has-[[data-card-title]:hover]/card:invisible group-has-[:focus-visible]/card:invisible'
})
function onCheckboxClick(event: MouseEvent, row: DriveNode) {
  event.stopPropagation()
  emit('select', row, event.shiftKey)
}
function stopIndex(row: DriveNode) {
  return row.name === focus.tabStop.value ? 0 : -1
}

const SKELETON_CARD_NAMES = [
  'w-3/4',
  'w-1/2',
  'w-2/3',
  'w-2/5',
  'w-4/5',
  'w-3/5',
  'w-1/2',
  'w-2/3',
  'w-3/4',
  'w-2/5',
]

const loading = computed(() => props.query.status === 'pending' && !props.query.rows.length)
const isBlank = useSkeletonDelay(loading, 200)
const FADE_IN = 'motion-safe:animate-[files-listing-fade-in_150ms_ease-out]'
const emptyFades = shallowRef(false)
let emptyFadeTimer: ReturnType<typeof setTimeout> | undefined
watch(
  loading,
  (isLoading) => {
    clearTimeout(emptyFadeTimer)
    if (isLoading) emptyFades.value = true
    else emptyFadeTimer = setTimeout(() => (emptyFades.value = false), 300)
  },
  { immediate: true },
)
onBeforeUnmount(() => clearTimeout(emptyFadeTimer))
const rows = computed(() => props.query.rows)
const {
  shownColumns,
  tracks: columnTracks,
  columnClass,
  rulerLabels,
  ruler,
} = useListColumns({
  listing,
  chosen: () => props.presentation.columns,
  rows: () => rows.value,
  labelOf: rulerLabel,
})
function rulerLabel(column: MeasuredColumn, row: DriveNode) {
  if (column === 'kind') return typeLabel(row)
  if (column === 'owner') return row.owner.full_name
  return row.audience ? audienceLabel(row.audience) : null
}
const byOpened = computed(() => props.dateColumn === 'opened')
const byTrashed = computed(() => props.dateColumn === 'trashed' && props.sortable === false)
const dateLabel = computed(() => {
  if (props.dateColumn === 'opened') return __('Opened')
  if (props.dateColumn === 'trashed') return __('Trashed')
  return __('Modified')
})
const headerCell = computed(() => (props.sortable === false ? ListHeaderCell : ListHeaderCellSort))
const allSelected = computed(() => rows.value.length > 0 && rows.value.every(isSelected))
const someSelected = computed(() => !allSelected.value && rows.value.some(isSelected))

onMounted(() => {
  observer = new IntersectionObserver(
    ([entry]) => {
      sentinelVisible.value = entry?.isIntersecting ?? false
    },
    { rootMargin: '240px' },
  )
  if (sentinel.value) observer.observe(sentinel.value)
})
watch(
  [sentinelVisible, () => props.query.isFetching, () => props.query.hasNext],
  () => {
    if (sentinelVisible.value && !props.query.error) void loadMore()
  },
  { flush: 'post' },
)
onBeforeUnmount(() => {
  observer?.disconnect()
  cancelLongPress()
})

function shows(column: FilesColumn) {
  return props.presentation.columns.includes(column)
}

function skeletonCells() {
  return shownColumns.value.map((column): SkeletonCell =>
    column === 'modified'
      ? { class: ['justify-end', columnClass(column)], hasDate: true }
      : { class: columnClass(column) },
  )
}
function isSelected(row: DriveNode) {
  return props.selection.includes(row.name)
}
function isHighlighted(row: DriveNode) {
  return isSelected(row) || row.name === props.menuTarget
}
const NO_DIVIDER = '[&_[data-slot=list-divider]]:!opacity-0'
const FOCUS_RING_INSIDE_ROW = [
  'focus-visible:[outline-offset:-2px]',
  'focus-visible:[&_[data-slot=list-divider]]:!opacity-0',
  '[&:focus-visible+*_[data-slot=list-divider]]:!opacity-0',
]
function runClasses(index: number) {
  const highlighted = (at: number) => {
    const row = rows.value[at]
    return row !== undefined && isHighlighted(row)
  }
  const prevHighlighted = highlighted(index - 1)
  if (!highlighted(index)) return prevHighlighted ? NO_DIVIDER : undefined
  return [
    '!bg-surface-gray-2',
    NO_DIVIDER,
    prevHighlighted && 'sm:!rounded-t-none',
    highlighted(index + 1) && 'sm:!rounded-b-none',
    'sm:focus-visible:!rounded-[10px]',
  ]
}
function toggleAll() {
  const names = new Set(rows.value.map((row) => row.name))
  emit(
    'update:selection',
    allSelected.value
      ? props.selection.filter((name) => !names.has(name))
      : [...new Set([...props.selection, ...names])],
  )
}
function headerProps(column: FilesSort, align?: 'end') {
  if (props.sortable === false)
    return { class: ['text-sm-medium text-ink-gray-5', align === 'end' && 'justify-end'] }
  return {
    align,
    direction: props.presentation.sort === column ? props.presentation.dir : null,
    onClick: () => emit('sort', column),
  }
}
const AUDIENCE_ICONS: Record<DriveAudience['kind'], string> = {
  public: 'lucide-globe',
  organization: 'lucide-building-2',
  link: 'lucide-link',
  people: 'lucide-users',
}
function audienceIcon(audience: DriveAudience) {
  return audience.kind === 'people' && audience.people <= 1
    ? 'lucide-lock'
    : AUDIENCE_ICONS[audience.kind]
}
function audienceLabel(audience: DriveAudience) {
  if (audience.kind === 'public') return __('Public')
  if (audience.kind === 'organization') return workspaceName.value || __('Your organization')
  if (audience.kind === 'link') return __('Anyone with the link')
  return audience.people <= 1 ? __('Only you') : __('{0} people', [audience.people])
}
type NameLink = AnchorHTMLAttributes & {
  onClick: (event: MouseEvent) => void
  onPointerenter: (event: PointerEvent) => void
}
function nameLink(row: DriveNode): NameLink | undefined {
  const href = props.nodeHref?.(row)
  if (!href) return undefined
  return {
    href,
    tabindex: -1,
    draggable: false,
    class: 'underline-offset-2 data-[new-tab]:underline [-webkit-touch-callout:none]',
    onClick: onNameClick,
    onPointerenter: watchNewTabKey,
  }
}
function onNameClick(event: MouseEvent) {
  if (isNewTabKey(event)) event.stopPropagation()
  else event.preventDefault()
}
function sharesOnClick(event: MouseEvent, row: DriveNode) {
  if (props.selectionMode || event.metaKey || event.ctrlKey || event.shiftKey) return false
  return !!props.canShare?.(row)
}
function onAccessClick(event: MouseEvent, row: DriveNode) {
  if (!sharesOnClick(event, row)) return
  event.stopPropagation()
  emit('share', row)
}
function onAccessDblclick(event: MouseEvent, row: DriveNode) {
  if (sharesOnClick(event, row)) event.stopPropagation()
}
function rowDate(row: DriveNode) {
  if (props.dateColumn === 'trashed') return formatModified(row.trashed_at)
  return formatModified(byOpened.value ? (row.opened_at ?? null) : row.modified)
}
function rowSize(row: DriveNode) {
  const bytes = row.kind === 'folder' ? row.contents_size : row.size
  return bytes ? formatBytes(bytes) : ''
}
function folderOf(row: DriveNode) {
  const parent = row.breadcrumbs?.at(-1)
  return parent ? locationTitle(parent) : ''
}
function breadcrumbText(row: DriveNode) {
  return row.breadcrumbs?.map(locationTitle).join(' / ') ?? ''
}
function cardMeta(row: DriveNode) {
  const date = rowDate(row)
  return row.owner.id === session.user.value?.id ? date : `${row.owner.full_name} · ${date}`
}
function itemAt(target: EventTarget | null) {
  const id =
    target instanceof Element
      ? target.closest(`[${LISTING_ITEM}]`)?.getAttribute(LISTING_ITEM)
      : null
  return id ? (rows.value.find((row) => row.name === id) ?? null) : null
}
function onPointerdown(event: PointerEvent) {
  touchPress = event.pointerType !== 'mouse'
  if (touchPress) event.preventDefault()
  else if (!startDrag(event)) startMarquee(event)
}
function startDrag(event: PointerEvent) {
  const row = props.drag && itemAt(event.target)
  return !!row && !!props.drag?.press(event, row)
}
const DROP_ROW = '!bg-surface-blue-2 ring-1 ring-inset ring-outline-blue-3'
const DROP_CARD = '!border-outline-blue-3 !bg-surface-blue-2'
function dragClasses(row: DriveNode, accepting: string) {
  if (props.drag?.isDragged(row.name)) return 'opacity-50'
  return props.drag?.accepts(row.name) ? accepting : undefined
}
function onContextMenu(event: MouseEvent) {
  if (touchPress) {
    event.preventDefault()
    return
  }
  emit('menu', itemAt(event.target), event)
}
function onRowClick(event: MouseEvent, row: DriveNode) {
  if (takeLongPressClick(event)) return
  if (props.selectionMode || event.metaKey || event.ctrlKey || event.shiftKey)
    emit('select', row, event.shiftKey)
  else emit('open', row)
}
async function loadMore() {
  if (!props.query.hasNext || props.query.isFetching || props.query.isFetchingNext) return
  let failed = false
  try {
    await loadUntilVisible({
      get rows() {
        return props.query.rows
      },
      get hasNext() {
        return props.query.hasNext && !props.query.isFetching && !failed
      },
      async fetchNext() {
        await props.query.fetchNext()
        failed = Boolean(props.query.error)
        return this
      },
    })
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'AbortError')) throw error
  }
}
function startLongPress(event: PointerEvent, row: DriveNode) {
  const checkedEventTarget = event.target
  if (!(checkedEventTarget instanceof Element)) return

  cancelLongPress()
  const control = checkedEventTarget.closest('button, [role="checkbox"]')
  if (event.pointerType === 'mouse' || (control && control !== event.currentTarget)) return
  longPress = setTimeout(() => {
    longPressFired = true
    emit('select', row, false)
  }, 500)
}
function takeLongPressClick(event: MouseEvent) {
  if (!longPressFired) return false
  longPressFired = false
  event.preventDefault()
  event.stopPropagation()
  return true
}
function cancelLongPress() {
  if (longPress) clearTimeout(longPress)
  longPress = null
}
function onKeydown(event: KeyboardEvent) {
  if (focus.onKeydown(event)) return
  const checkedEventTarget = event.target
  if (!(checkedEventTarget instanceof HTMLElement)) return

  const target = checkedEventTarget
  const node = rows.value.find((row) => row.name === target.dataset.node)
  if (!node) return
  if (event.key === 'Enter') {
    event.preventDefault()
    if (!isNewTabKey(event)) emit('open', node)
  }
  if (event.key === ' ') {
    event.preventDefault()
    emit('select', node, event.shiftKey)
  }
}
</script>

<style>
@keyframes files-listing-fade-in {
  from {
    opacity: 0;
  }
}
</style>
