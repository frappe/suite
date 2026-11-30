<template>
  <div class="group/card relative flex w-full min-w-0 select-none">
    <component
      :is="tag"
      :type="tag === 'button' ? 'button' : undefined"
      v-bind="$attrs"
      class="relative flex aspect-[1.7] w-full min-w-0 flex-col items-start gap-3 overflow-hidden rounded-5 border p-3 text-start transition-colors focus-visible:focus-ring"
      :class="
        selected
          ? 'border-outline-gray-3 bg-surface-gray-2'
          : 'border-outline-gray-1 bg-surface-elevation-1 group-hover/card:border-outline-gray-2 group-hover/card:bg-surface-gray-1 dark:group-hover/card:bg-surface-elevation-2'
      "
    >
      <span class="relative -mx-3 -mt-3 min-h-0 w-[calc(100%+1.5rem)] flex-1 px-3 pt-3">
        <img
          v-if="previewUrl"
          :src="previewUrl"
          alt=""
          loading="lazy"
          decoding="async"
          class="absolute inset-0 size-full border-b border-outline-gray-1 object-cover transition-opacity"
          :class="[onImage ? 'opacity-100' : 'opacity-0', isDocument && 'object-top']"
          @load="previewLoaded"
          @error="onPreviewError"
        />
        <span
          class="relative block size-4.5"
          :class="[nodeIcon(node), nodeIconTint(node), onImage && 'invisible', iconClass]"
          aria-hidden="true"
        />
      </span>
      <span class="relative flex w-full min-w-0 flex-col gap-0.5">
        <span class="flex w-full min-w-0 items-center">
          <component
            :is="titleLink ? 'a' : 'span'"
            class="truncate text-base font-medium text-ink-gray-8"
            :title="node.title"
            data-card-title
            v-bind="titleLink"
            >{{ node.title }}</component
          >
          <StarredIcon v-if="node.favourite" class="ml-1.5 size-3.5 shrink-0" />
        </span>
        <span class="flex min-w-0 items-center gap-1 text-xs text-ink-gray-5">
          <slot name="meta"
            ><span class="truncate">{{ meta }}</span></slot
          >
        </span>
      </span>
      <slot />
    </component>
    <slot name="actions" :on-image="onImage" />
  </div>
</template>

<script setup lang="ts">
import { computed, type AnchorHTMLAttributes, type Component, type HTMLAttributes } from 'vue'

import type { DriveNode } from '@/apps/drive/client/types'
import { nodeIcon, nodeIconTint } from '@/apps/drive/files/internal/icons'
import StarredIcon from '@/apps/drive/files/internal/StarredIcon.vue'

import { useNodePreview } from './nodePreview'

defineOptions({ inheritAttrs: false })

const props = defineProps<{
  as?: string | Component
  node: Pick<
    DriveNode,
    'name' | 'title' | 'kind' | 'mime' | 'content_doctype' | 'preview' | 'favourite'
  >
  meta?: string
  selected?: boolean
  iconClass?: HTMLAttributes['class']
  titleLink?: AnchorHTMLAttributes & {
    onClick?: (event: MouseEvent) => void
    onPointerenter?: (event: PointerEvent) => void
  }
}>()
const emit = defineEmits<{
  'preview-error': []
}>()

const tag = computed(() => props.as ?? 'button')
const {
  url: previewUrl,
  shown: onImage,
  loaded: previewLoaded,
  failed: previewFailed,
} = useNodePreview(() => props.node)
const isDocument = computed(() => props.node.mime === 'application/pdf')

function onPreviewError() {
  if (previewFailed()) emit('preview-error')
}
</script>
