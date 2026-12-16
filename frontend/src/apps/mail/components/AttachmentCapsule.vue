<template>
  <div
    v-if="row"
    class="hover:border-outline-gray-3 flex cursor-pointer items-center gap-3 rounded-6 border p-2"
  >
    <span
      class="bg-surface-gray-2 flex size-9 shrink-0 items-center justify-center rounded-4"
      aria-hidden="true"
    >
      <span
        v-if="typeof fileIcon === 'string'"
        :class="fileIcon"
        class="size-5"
        aria-hidden="true"
      />
      <component :is="fileIcon" v-else class="size-5" />
    </span>
    <span class="min-w-0 flex-1">
      <Tooltip :text="fileName" :disabled="isMobile">
        <span v-if="nameParts" class="text-ink-gray-8 flex min-w-0 text-base">
          <span class="truncate">{{ nameParts.head }}</span>
          <span class="shrink-0 whitespace-pre">{{ nameParts.tail }}</span>
        </span>
        <span v-else class="text-ink-gray-8 block truncate text-base">{{ fileName }}</span>
      </Tooltip>
      <span v-if="size" class="text-ink-gray-5 block text-sm">{{ formatBytes(size) }}</span>
    </span>
    <Button
      v-if="blobID"
      variant="ghost"
      class="touch-target shrink-0"
      :loading="isDownloading"
      :aria-label="__('Download {0}', [fileName])"
      @click.stop.prevent="downloadAttachment"
    >
      <template #icon>
        <span class="lucide-download text-ink-gray-5 icon" aria-hidden="true" />
      </template>
    </Button>
  </div>
  <div
    v-else
    class="group/capsule hover:border-outline-gray-3 flex cursor-pointer items-center rounded-full border"
    :class="compact ? 'h-7 gap-1.5 px-2.5' : 'space-x-1.5 px-2 py-1'"
  >
    <div class="text-ink-gray-4">
      <span
        v-if="isDownloading || progress !== undefined"
        class="lucide-loader size-4 shrink-0 animate-spin"
        aria-hidden="true"
      />
      <template v-else>
        <span
          v-if="typeof fileIcon === 'string'"
          :class="[fileIcon, { 'sm:group-hover/capsule:hidden': blobID }]"
          class="size-4 shrink-0"
          aria-hidden="true"
        />
        <component
          :is="fileIcon"
          v-else
          class="size-4 shrink-0"
          :class="{ 'sm:group-hover/capsule:hidden': blobID }"
        />
        <button
          class="hidden"
          :class="{ 'sm:group-hover/capsule:block': blobID }"
          :aria-label="__('Download {0}', [fileName])"
          @click.stop.prevent="downloadAttachment"
        >
          <span class="lucide-download hover:text-ink-gray-8 size-4 shrink-0" aria-hidden="true" />
        </button>
      </template>
    </div>
    <span v-if="nameParts" class="flex min-w-0" :class="textSize">
      <span class="truncate">{{ nameParts.head }}</span>
      <span class="shrink-0 whitespace-pre">{{ nameParts.tail }}</span>
    </span>
    <span v-else class="truncate" :class="textSize">{{ fileName }}</span>
    <span v-if="progress !== undefined" class="text-ink-gray-5 shrink-0 text-sm tabular-nums">
      {{ Math.round(progress) }}%
    </span>
    <span v-else-if="size" class="text-ink-gray-5 shrink-0 text-sm">{{ formatBytes(size) }}</span>
    <button
      v-if="removable"
      type="button"
      class="text-ink-gray-5 hover:text-ink-gray-8 -mr-0.5 flex shrink-0 rounded-full p-0.5"
      :aria-label="__('Remove {0}', [fileName])"
      @click.stop.prevent="emit('remove')"
    >
      <span class="lucide-x size-3.5" aria-hidden="true" />
    </button>
  </div>
</template>

<script setup lang="ts">
import { Button, Tooltip } from 'frappe-ui'
import { computed, ref } from 'vue'

import { getAttachmentUrl } from '@/apps/mail/resources'
import { downloadUrlAsFile, formatBytes, getFileIcon } from '@/apps/mail/utils'
import { useScreenSize } from '@/apps/mail/utils/composables'

const {
  fileName,
  blobID,
  type,
  account,
  size,
  progress,
  removable = false,
  truncateMiddle = false,
  compact = false,
  row = false,
} = defineProps<{
  fileName: string
  blobID?: string
  type?: string
  account?: string
  size?: number
  progress?: number
  removable?: boolean
  truncateMiddle?: boolean
  compact?: boolean
  row?: boolean
}>()

const emit = defineEmits<{ remove: [] }>()

const { isMobile } = useScreenSize()

const fileIcon = computed(() => getFileIcon(type))

const textSize = computed(() => (compact ? 'text-p-sm' : 'text-sm'))

const TAIL_BEFORE_EXTENSION = 4
const nameParts = computed(() => {
  if (!isMobile.value && !truncateMiddle && !row) return null
  const dot = fileName.lastIndexOf('.')
  const extension = dot > 0 && fileName.length - dot <= 10 ? fileName.length - dot : 0
  const tailLength = extension + TAIL_BEFORE_EXTENSION
  if (fileName.length <= tailLength + 4) return null
  return { head: fileName.slice(0, -tailLength), tail: fileName.slice(-tailLength) }
})

const isDownloading = ref(false)

const downloadAttachment = async () => {
  if (!blobID) return

  isDownloading.value = true
  try {
    const url = await getAttachmentUrl(blobID, type, account)
    downloadUrlAsFile(url, fileName || 'attachment')
  } catch {
  } finally {
    isDownloading.value = false
  }
}
</script>
