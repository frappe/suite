<template>
  <Dialog v-model:open="open" :title="props.title ?? __('Choose a file')" size="lg">
    <div class="flex flex-col gap-4">
      <TabButtons v-if="props.doctypes" v-model="mode" :options="modeOptions" fluid />
      <div v-if="!props.doctypes || mode === 'browse'" class="flex flex-col gap-4">
        <DriveBrowser
          :active="open"
          :doctypes="props.doctypes"
          :empty-label="__('Nothing in this folder')"
          :list-label="(name) => __('Files in {0}', [name])"
          @update:location="picked = null"
        >
          <template #row="{ node, openFolder }">
            <button
              type="button"
              class="flex h-11 w-full items-center gap-2.5 rounded-4 px-2 text-start text-lg text-ink-gray-8 transition-colors hover:bg-surface-gray-2 active:bg-surface-gray-3 aria-pressed:bg-surface-gray-3 sm:h-9 sm:text-base"
              :aria-pressed="node.kind === 'folder' ? undefined : picked?.name === node.name"
              @click="node.kind === 'folder' ? openFolder(node) : (picked = node)"
              @dblclick="node.kind !== 'folder' && choose(node)"
            >
              <span
                class="size-4 shrink-0"
                :class="[nodeIcon(node), nodeIconTint(node)]"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1 truncate" :title="node.title">{{ node.title }}</span>
              <span
                v-if="node.kind === 'folder'"
                class="lucide-chevron-right size-4 shrink-0 text-ink-gray-4"
                aria-hidden="true"
              />
              <span v-else class="shrink-0 text-sm text-ink-gray-5">{{ __(typeLabel(node)) }}</span>
            </button>
          </template>
        </DriveBrowser>
      </div>
      <template v-else>
        <TextInput
          v-model="searchTerm"
          type="search"
          :placeholder="__('Search documents')"
          :aria-label="__('Search documents')"
          class="w-full"
        >
          <template #prefix
            ><span class="lucide-search size-4 text-ink-gray-5" aria-hidden="true"
          /></template>
        </TextInput>
        <div class="overflow-hidden rounded-6 border border-outline-gray-1">
          <div
            class="h-72 overflow-y-auto overscroll-contain p-1.5"
            :aria-busy="listed.status === 'pending'"
          >
            <div v-if="listed.status === 'pending'" aria-hidden="true">
              <div
                v-for="width in SKELETON_WIDTHS"
                :key="width"
                class="flex h-11 items-center gap-2.5 px-2 sm:h-9"
              >
                <Skeleton class="size-4 shrink-0 rounded-1 bg-surface-gray-3" />
                <Skeleton class="h-2 rounded-full bg-surface-gray-3" :class="width" />
              </div>
            </div>
            <LoadFailed
              v-else-if="listed.status === 'error' && !listed.rows.length"
              :title="__('Could not load documents')"
              :retry="() => listed.refetch()"
            />
            <p
              v-else-if="!matchingRows.length && !listed.hasNext"
              class="flex h-full items-center justify-center px-4 text-center text-p-sm text-ink-gray-5"
            >
              {{ searching ? __('No matching documents') : __('No recent documents') }}
            </p>
            <ul v-else :aria-label="__('Documents')">
              <li v-for="node in matchingRows" :key="node.name">
                <button
                  type="button"
                  class="flex h-11 w-full items-center gap-2.5 rounded-4 px-2 text-start text-lg text-ink-gray-8 transition-colors hover:bg-surface-gray-2 active:bg-surface-gray-3 aria-pressed:bg-surface-gray-3 sm:h-9 sm:text-base"
                  :aria-pressed="picked?.name === node.name"
                  @click="picked = node"
                  @dblclick="choose(node)"
                >
                  <span
                    class="size-4 shrink-0"
                    :class="[nodeIcon(node), nodeIconTint(node)]"
                    aria-hidden="true"
                  />
                  <span class="min-w-0 flex-1 truncate" :title="node.title">{{ node.title }}</span>
                  <span class="shrink-0 text-sm text-ink-gray-5">{{ __(typeLabel(node)) }}</span>
                </button>
              </li>
            </ul>
            <div v-if="listed.hasNext" class="flex justify-center p-2">
              <Button
                :label="__('Load more')"
                :loading="listed.isFetchingNext"
                @click="listed.fetchNext()"
              />
            </div>
          </div>
        </div>
      </template>
      <div class="flex items-center justify-end gap-2">
        <Button :label="__('Cancel')" @click="open = false" />
        <Button
          variant="solid"
          theme="gray"
          :label="props.action ?? __('Choose')"
          :disabled="!picked"
          @click="picked && choose(picked)"
        />
      </div>
    </div>
  </Dialog>
</template>

<script setup lang="ts">
import { Button, Dialog, Skeleton, TabButtons, TextInput } from 'frappe-ui'
import { computed, ref, watch } from 'vue'

import { api, useInfiniteQuery } from '@/api'
import type { DriveNode } from '@/apps/drive/client/types'
import { LoadFailed } from '@/platform/load-failed'
import { translate as __ } from '@/platform/translation'

import { nodeIcon, nodeIconTint, useNodeTypeLabel } from '../internal/icons'
import DriveBrowser from './DriveBrowser.vue'

const props = defineProps<{ title?: string; action?: string; doctypes?: readonly string[] }>()
const typeLabel = useNodeTypeLabel()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ choose: [node: DriveNode] }>()
const picked = ref<DriveNode | null>(null)
const mode = ref<'recent' | 'browse'>('browse')
const searchTerm = ref('')
const searching = computed(() => !!searchTerm.value.trim())
const modeOptions = computed(() => [
  { value: 'recent', label: __('Recent') },
  { value: 'browse', label: __('Browse') },
])
const SKELETON_WIDTHS = ['w-40', 'w-28', 'w-48', 'w-32']
watch(
  () => props.doctypes,
  (doctypes) => {
    if (doctypes?.length) mode.value = 'recent'
  },
  { immediate: true },
)
watch(open, () => {
  picked.value = null
  if (props.doctypes?.length) mode.value = 'recent'
  searchTerm.value = ''
})
const listed = useInfiniteQuery(api.drive.views.list, () => {
  if (!open.value || !props.doctypes || mode.value !== 'recent') return false
  const term = searchTerm.value.trim()
  return term ? { view: 'search', term, limit: 60 } : { view: 'recents', limit: 60 }
})
const matchingRows = computed(() =>
  listed.rows.filter(
    (row): row is DriveNode =>
      'name' in row &&
      row.kind === 'document' &&
      !!row.content_doctype &&
      !!props.doctypes?.includes(row.content_doctype),
  ),
)
watch(
  [
    () => open.value,
    () => mode.value,
    () => searchTerm.value,
    () => listed.status,
    () => listed.hasNext,
    () => listed.isFetchingNext,
    () => listed.error,
    () => matchingRows.value.length,
  ],
  () => {
    if (
      !open.value ||
      mode.value !== 'recent' ||
      matchingRows.value.length ||
      listed.status === 'pending' ||
      listed.status === 'error' ||
      !listed.hasNext ||
      listed.isFetchingNext ||
      listed.error
    )
      return
    void listed.fetchNext()
  },
  { immediate: true },
)

function choose(node: DriveNode) {
  emit('choose', node)
  open.value = false
}
</script>
