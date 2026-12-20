<template>
  <div class="flex flex-col gap-4">
    <TabButtons
      v-if="rootOptions.length > 1"
      :key="tabsKey"
      :model-value="rootKind"
      :options="rootOptions"
      fluid
      @update:model-value="
        (value) => {
          if (value === 'personal' || value === 'organization') rootKind = value
        }
      "
    />
    <div class="overflow-hidden rounded-6 border border-outline-gray-1">
      <div
        class="flex h-11 items-center gap-1 border-b border-outline-gray-1 ps-1.5"
        :class="canCreateFolder ? 'pe-1.5' : 'pe-3'"
      >
        <Button
          variant="ghost"
          icon="lucide-arrow-left"
          :label="__('Back')"
          :disabled="trail.length < 2"
          @click="openCrumb(trail.length - 2)"
        />
        <Breadcrumbs :items="crumbs" class="min-w-0 flex-1" />
        <Button
          v-if="canCreateFolder"
          variant="ghost"
          icon="lucide-folder-plus"
          :tooltip="__('New folder')"
          :aria-label="__('New folder')"
          :disabled="newFolderTitle !== null || noRoot"
          @click="startNewFolder"
        />
      </div>
      <div
        ref="listElement"
        tabindex="-1"
        class="h-72 overflow-y-auto overscroll-contain p-1.5 focus-visible:outline-none"
        :aria-busy="rows.status === 'pending' && !noRoot"
      >
        <form
          v-if="newFolderTitle !== null"
          class="flex h-11 items-center gap-2.5 px-2 sm:h-9"
          @submit.prevent="createFolder"
        >
          <span class="size-4 shrink-0" :class="NEW_FOLDER_ICON" aria-hidden="true" />
          <TextInput
            ref="newFolderInput"
            v-model="newFolderTitle"
            class="min-w-0 flex-1"
            :aria-label="__('Folder name')"
            @update:model-value="createFolderMutation.reset()"
            @keydown.escape.stop.prevent="newFolderTitle = null"
          />
          <Button type="submit" :label="__('Create')" :loading="createFolderMutation.isPending" />
        </form>
        <ErrorMessage
          v-if="newFolderTitle !== null && createFolderMutation.error"
          class="px-2 pb-1.5"
          :message="createFolderMutation.error.message"
        />
        <p
          v-if="noRoot"
          class="flex h-full items-center justify-center px-4 text-center text-p-sm text-ink-gray-5"
        >
          {{ __('You have no folders to choose from') }}
        </p>
        <div v-else-if="rows.status === 'pending'" aria-hidden="true">
          <div
            v-for="width in SKELETON_WIDTHS"
            :key="width"
            class="flex h-11 items-center gap-2.5 px-2 sm:h-9"
          >
            <Skeleton class="size-4 shrink-0 rounded-1" :class="SKELETON_BAR" />
            <Skeleton class="h-2 rounded-full" :class="[SKELETON_BAR, width]" />
          </div>
        </div>
        <LoadFailed
          v-else-if="rows.status === 'error' && !rows.rows.length"
          :title="__('Could not load files')"
          :retry="() => rows.refetch()"
        />
        <p
          v-else-if="!visibleRows.length && !rows.hasNext && newFolderTitle === null"
          class="flex h-full items-center justify-center px-4 text-center text-p-sm text-ink-gray-5"
        >
          {{ emptyLabel }}
        </p>
        <ul v-else :aria-label="listLabel(location?.label ?? __('this folder'))">
          <li v-for="node in visibleRows" :key="node.name">
            <slot name="row" :node :open-folder="openFolder" />
          </li>
        </ul>
        <div v-if="rows.hasNext" class="flex justify-center p-2">
          <Button
            :label="__('Load more')"
            :loading="rows.isFetchingNext"
            @click="rows.fetchNext()"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Breadcrumbs, Button, ErrorMessage, Skeleton, TabButtons, TextInput } from 'frappe-ui'
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'

import { api, useInfiniteQuery, useMutation, useQuery } from '@/api'
import type { DriveAccess, DriveNode } from '@/apps/drive/client/types'
import { LoadFailed } from '@/platform/load-failed'
import { translate as __ } from '@/platform/translation'

import { nodeIcon, nodeIconTint } from '../internal/icons'
import { locationLabel, locationTitle } from '../internal/locations'
import { useOpenedKey } from '../internal/openedKey'
import { fetchHiddenPages } from './hiddenPages'
import { SKELETON_BAR } from './listSkeleton'

export interface BrowserLocation {
  node: string
  title: string
  label: string
  access?: DriveAccess
}

const props = withDefaults(
  defineProps<{
    active: boolean
    root?: string
    startRoot?: 'personal' | 'organization' | null
    startFolder?: string | null
    type?: string
    doctypes?: readonly string[]
    canOpen?: (folder: string) => boolean
    emptyLabel: string
    listLabel: (folder: string) => string
    canCreateFolder?: boolean
  }>(),
  {
    startRoot: null,
    startFolder: null,
    type: undefined,
    canOpen: () => true,
    canCreateFolder: false,
  },
)
const location = defineModel<BrowserLocation | null>('location', { default: null })

const SKELETON_WIDTHS = ['w-40', 'w-28', 'w-48', 'w-32']
const FOLDER = { kind: 'folder', title: '', mime: null, content_doctype: null } as const
const NEW_FOLDER_ICON = [nodeIcon(FOLDER), nodeIconTint(FOLDER)]
const listElement = useTemplateRef<HTMLElement>('listElement')
const tabsKey = useOpenedKey(listElement)
const discovered = useQuery(api.drive.roots.list, {})
const rootKind = ref<'personal' | 'organization'>('personal')
const trail = ref<Array<{ node: string; title: string; access?: DriveAccess }>>([])
const rootOptions = computed(() => {
  const roots = discovered.data
  const options: Array<{ value: 'personal' | 'organization'; label: string }> = []
  if (roots?.personal) options.push({ value: 'personal', label: __('My files') })
  if (roots?.organization)
    options.push({ value: 'organization', label: locationLabel('organization') })
  return options.filter((option) => !props.root || roots?.[option.value]?.node === props.root)
})
watch(
  rootOptions,
  (options) => {
    if (options.length === 1) rootKind.value = options[0]!.value
  },
  { immediate: true },
)
watch(
  [() => props.active, () => props.startRoot],
  () => {
    if (props.active && !props.root)
      rootKind.value = props.startRoot ?? rootOptions.value[0]?.value ?? 'personal'
  },
  { immediate: true },
)
const selectedRoot = computed(() => discovered.data?.[rootKind.value] ?? null)
const noRoot = computed(() => !!discovered.data && !rootOptions.value.length)

const start = useQuery(api.drive.nodes.get, () =>
  props.active && props.startFolder
    ? { node: props.startFolder, expand: 'access,breadcrumbs' }
    : false,
)
const startTrail = computed(() => {
  const folder = start.data
  if (!folder || folder.state !== 'Active' || folder.root !== selectedRoot.value?.node) return null
  const path = [
    ...(folder.breadcrumbs ?? []).map((crumb) => ({ node: crumb.name, title: crumb.title })),
    { node: folder.name, title: folder.title, access: folder.access },
  ]
  return path.every((crumb) => props.canOpen(crumb.node)) ? path : null
})

watch(
  [() => selectedRoot.value?.node, () => props.active],
  () => {
    if (props.active && selectedRoot.value)
      trail.value = startTrail.value ?? [{ ...selectedRoot.value }]
  },
  { immediate: true },
)
watch(
  () => startTrail.value?.map((crumb) => crumb.node).join('/'),
  () => {
    const path = startTrail.value
    if (
      props.active &&
      path &&
      trail.value.length === 1 &&
      trail.value[0]?.node === selectedRoot.value?.node
    )
      trail.value = path
  },
)

const crumbs = computed(() =>
  trail.value.map((crumb, index) => ({
    label: locationTitle({ name: crumb.node, title: crumb.title }, discovered.data),
    onClick: () => openCrumb(index),
  })),
)
watch(
  [trail, crumbs],
  () => {
    const crumb = trail.value.at(-1)
    location.value = crumb ? { ...crumb, label: crumbs.value.at(-1)?.label ?? crumb.title } : null
  },
  { immediate: true, deep: true },
)
const rows = useInfiniteQuery(api.drive.nodes.children, () =>
  location.value
    ? {
        node: location.value.node,
        ...(props.type && { type: props.type }),
        expand: 'access',
        order_by: 'title',
        ascending: true,
      }
    : false,
)
const visibleRows = computed(() =>
  props.doctypes
    ? rows.rows.filter(
        (node) =>
          node.kind === 'folder' ||
          (node.kind === 'document' &&
            !!node.content_doctype &&
            props.doctypes?.includes(node.content_doctype)),
      )
    : rows.rows,
)
fetchHiddenPages(
  () => props.active && !!props.doctypes && !!location.value,
  () => visibleRows.value.length,
  rows,
  () => [props.active, props.doctypes, location.value?.node],
)

const newFolderTitle = ref<string | null>(null)
const newFolderInput = useTemplateRef<{ inputElement: HTMLInputElement | null }>('newFolderInput')
const createFolderMutation = useMutation(api.drive.nodes.createFolder, { silent: true })
watch([() => props.active, () => location.value?.node], () => {
  newFolderTitle.value = null
  createFolderMutation.reset()
})
async function startNewFolder() {
  newFolderTitle.value = __('Untitled folder')
  await nextTick()
  const input = newFolderInput.value?.inputElement
  input?.focus()
  input?.select()
}
async function createFolder() {
  const parent = location.value?.node
  const title = newFolderTitle.value?.trim()
  if (!parent || !title || createFolderMutation.isPending) return
  const folder = await createFolderMutation.run({ kind: 'folder', parent_node: parent, title })
  openFolder(folder)
}

function openFolder(folder: DriveNode) {
  trail.value.push({ node: folder.name, title: folder.title, access: folder.access })
  focusList()
}
function openCrumb(index: number) {
  if (index < 0 || index >= trail.value.length - 1) return
  trail.value = trail.value.slice(0, index + 1)
  focusList()
}
function focusList() {
  void nextTick(() => listElement.value?.focus())
}
</script>
