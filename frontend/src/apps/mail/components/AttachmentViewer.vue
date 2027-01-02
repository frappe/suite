<template>
  <Teleport :to="overlayLayer ?? 'body'">
    <Transition
      enter-active-class="transition-opacity duration-200"
      enter-from-class="opacity-0"
      enter-to-class="opacity-100"
      leave-active-class="transition-opacity duration-200"
      leave-from-class="opacity-100"
      leave-to-class="opacity-0"
    >
      <div
        v-if="show"
        data-attachment-viewer
        class="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/90 pb-[calc(0.5rem+env(safe-area-inset-bottom))] pl-[calc(0.5rem+env(safe-area-inset-left))] pr-[calc(0.5rem+env(safe-area-inset-right))] pt-[calc(0.5rem+env(safe-area-inset-top))] text-gray-300 sm:pb-[calc(1rem+env(safe-area-inset-bottom))] sm:pl-[calc(1rem+env(safe-area-inset-left))] sm:pr-[calc(1rem+env(safe-area-inset-right))] sm:pt-[calc(1rem+env(safe-area-inset-top))]"
        @click.self="closeViewer"
      >
        <div class="flex w-full justify-between">
          <div class="flex max-w-2xl items-center space-x-2 truncate rounded-4">
            <span
              v-if="typeof currentAttachmentIcon === 'string'"
              :class="currentAttachmentIcon"
              class="h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <component :is="currentAttachmentIcon" v-else class="h-4 w-4 shrink-0" />
            <span class="truncate text-base-medium">
              {{ currentAttachment?.filename }}
            </span>
          </div>
          <div class="shrink-0 space-x-2 sm:space-x-4">
            <button
              v-if="previewUrl && !isLoading && canPrint"
              class="rounded-4 p-1.5 hover:bg-white/20"
              :aria-label="__('Print')"
              @click="printAttachment"
            >
              <span class="lucide-printer h-4 w-4" aria-hidden="true" />
            </button>
            <button
              v-if="previewUrl && !isLoading"
              :disabled="isDownloading"
              class="rounded-4 p-1.5 hover:bg-white/20 disabled:opacity-50"
              :aria-label="__('Download')"
              @click="downloadAttachment"
            >
              <span class="lucide-download h-4 w-4" aria-hidden="true" />
            </button>
            <button
              class="rounded-4 p-1.5 hover:bg-white/20"
              :aria-label="__('Close')"
              @click="closeViewer"
            >
              <span class="lucide-x h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div class="flex h-full w-full items-center justify-center" @click.self="closeViewer">
          <span
            v-if="isLoading"
            class="lucide-loader-circle h-8 w-8 animate-spin"
            aria-hidden="true"
          />
          <div
            v-else-if="previewUrl"
            class="flex h-full w-full items-center justify-center"
            @click.self="closeViewer"
          >
            <img
              v-if="isImage"
              :src="previewUrl"
              :alt="currentAttachment?.filename"
              class="max-h-[85vh] max-w-full object-contain"
            />
            <template v-else-if="isPDF && !pdfFailed">
              <div v-if="isMobile" class="relative flex h-[85vh] w-full max-w-6xl justify-center">
                <span
                  v-if="!pdfLoaded"
                  class="lucide-loader-circle absolute top-1/2 h-8 w-8 animate-spin"
                  aria-hidden="true"
                />
                <VuePdfEmbed
                  annotation-layer
                  text-layer
                  :source="previewUrl"
                  class="h-full w-full space-y-2 overflow-auto"
                  @loaded="pdfLoaded = true"
                  @loading-failed="onPdfError"
                  @rendering-failed="onPdfError"
                />
              </div>
              <embed
                v-else
                :src="previewUrl"
                type="application/pdf"
                class="h-[85vh] w-full max-w-6xl"
              />
            </template>

            <video
              v-else-if="isVideo"
              :src="previewUrl"
              :title="__('Video preview')"
              controls
              class="max-h-[85vh] max-w-full"
            />
            <audio
              v-else-if="isAudio"
              :src="previewUrl"
              :title="__('Audio preview')"
              controls
              class="w-full max-w-2xl"
            />
            <div v-else class="flex flex-col items-center justify-center space-y-4">
              <span class="lucide-file h-16 w-16" aria-hidden="true" />
              <p class="text-sm">
                {{
                  pdfFailed
                    ? __('This PDF could not be displayed here.')
                    : __('Preview not available for this file type')
                }}
              </p>
              <Button
                :label="__('Download')"
                icon-left="lucide-download"
                :disabled="isDownloading"
                @click="downloadAttachment"
              />
            </div>
          </div>
          <div v-else class="flex flex-col items-center justify-center space-y-4">
            <span class="lucide-file h-16 w-16" aria-hidden="true" />
            <p class="text-sm">{{ __('Failed to load attachment') }}</p>
          </div>
        </div>

        <div
          v-if="attachments && attachments.length > 1"
          class="flex items-center max-sm:w-full max-sm:justify-between sm:space-x-4"
        >
          <button
            :disabled="currentIndex === 0"
            class="rounded-4 p-1.5 disabled:opacity-50"
            :class="{ 'hover:bg-white/20': currentIndex !== 0 }"
            :aria-label="__('Previous attachment')"
            @click="previousAttachment"
          >
            <span class="lucide-chevron-left h-4 w-4" aria-hidden="true" />
          </button>
          <span class="text-sm">
            {{ __('{0} of {1}', [(currentIndex + 1).toString(), attachments.length.toString()]) }}
          </span>
          <button
            :disabled="currentIndex === attachments.length - 1"
            class="rounded-4 p-1.5 disabled:opacity-50"
            :class="{ 'hover:bg-white/20': currentIndex !== attachments.length - 1 }"
            :aria-label="__('Next attachment')"
            @click="nextAttachment"
          >
            <span class="lucide-chevron-right h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { Button, usePortalTarget } from 'frappe-ui'
import 'vue-pdf-embed/dist/styles/annotationLayer.css'
import 'vue-pdf-embed/dist/styles/textLayer.css'
import { computed, defineAsyncComponent, onMounted, onUnmounted, ref, watch } from 'vue'

import { getAttachmentUrl } from '@/apps/mail/resources'
import type { Attachment } from '@/apps/mail/types'
import { getFileIcon, revokeObjectUrlAfterDownload } from '@/apps/mail/utils'
import { useScreenSize } from '@/apps/mail/utils/composables'
import { imagePrintDocument } from '@/apps/mail/utils/html'

const VuePdfEmbed = defineAsyncComponent(async () => {
  await import('@/platform/pdf')
  return import('vue-pdf-embed/dist/index.essential.mjs')
})

const { attachments, initialIndex, account } = defineProps<{
  attachments?: Attachment[]
  initialIndex?: number
  account?: string
}>()

const overlayLayer = usePortalTarget()

const { isMobile } = useScreenSize()

const show = defineModel<boolean>({ required: true })
const currentIndex = ref(initialIndex || 0)
const isDownloading = ref(false)
const previewUrl = ref<string | null>(null)
const pdfLoaded = ref(false)
const pdfFailed = ref(false)

const onPdfError = (error: unknown) => {
  pdfFailed.value = true
  console.error('[mail] PDF preview failed', error)
}

const currentAttachment = computed(() => attachments?.[currentIndex.value])
const currentAttachmentIcon = computed(() => getFileIcon(currentAttachment.value?.type))
const isImage = computed(() => currentAttachment.value?.type?.startsWith('image/'))
const isPDF = computed(() => currentAttachment.value?.type === 'application/pdf')
const isVideo = computed(() => currentAttachment.value?.type?.startsWith('video/'))
const isAudio = computed(() => currentAttachment.value?.type?.startsWith('audio/'))
const canPrint = computed(() => isImage.value || isPDF.value)

const downloadedUrl = ref<string | null>(null)

const releasePreview = () => {
  if (!previewUrl.value) return

  if (previewUrl.value === downloadedUrl.value) revokeObjectUrlAfterDownload(previewUrl.value)
  else URL.revokeObjectURL(previewUrl.value)

  downloadedUrl.value = null
  previewUrl.value = null
}

const closeViewer = () => {
  show.value = false
  releasePreview()
}

const previousAttachment = () => {
  if (currentIndex.value > 0) currentIndex.value--
}

const nextAttachment = () => {
  if (attachments && currentIndex.value < attachments.length - 1) currentIndex.value++
}

const isLoading = ref(false)
let previewRequest: AbortController | undefined
const loadAttachment = async () => {
  previewRequest?.abort()
  previewRequest = undefined
  isLoading.value = false
  releasePreview()
  const attachment = currentAttachment.value
  if (!attachment?.blob_id) return
  const request = new AbortController()
  previewRequest = request
  isLoading.value = true
  pdfLoaded.value = false
  pdfFailed.value = false
  try {
    const url = await getAttachmentUrl(attachment.blob_id, attachment.type, account, request.signal)
    if (previewRequest !== request || !show.value) URL.revokeObjectURL(url)
    else previewUrl.value = url
  } catch {
  } finally {
    if (previewRequest === request) isLoading.value = false
  }
}

const downloadAttachment = () => {
  if (!currentAttachment.value?.blob_id || !previewUrl.value) return

  isDownloading.value = true
  downloadedUrl.value = previewUrl.value
  const link = document.createElement('a')
  link.href = previewUrl.value
  link.download = currentAttachment.value?.filename || 'attachment'
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  isDownloading.value = false
}

const printAttachment = () => {
  if (!previewUrl.value || !canPrint.value) return

  const iframe = document.createElement('iframe')
  iframe.style.position = 'fixed'
  iframe.style.right = '0'
  iframe.style.bottom = '0'
  iframe.style.width = '0'
  iframe.style.height = '0'
  iframe.style.border = 'none'
  document.body.appendChild(iframe)

  const iframeDoc = iframe.contentWindow?.document
  if (!iframeDoc) return document.body.removeChild(iframe)

  if (isPDF.value) {
    iframe.style.width = '100%'
    iframe.style.height = '100%'
    iframe.src = previewUrl.value
    iframe.onload = () => {
      iframe.contentWindow?.print()
      setTimeout(() => document.body.removeChild(iframe), 1000)
    }
    return
  }

  iframe.srcdoc = imagePrintDocument(currentAttachment.value?.filename || 'Print', previewUrl.value)

  iframe.onload = () => {
    iframe.contentWindow?.print()
    setTimeout(() => document.body.removeChild(iframe), 1000)
  }
}

watch(show, (val) => {
  if (!val) {
    previewRequest?.abort()
    isLoading.value = false
    releasePreview()
    return
  }

  if (currentIndex.value === initialIndex) loadAttachment()
  else currentIndex.value = initialIndex || 0
})

watch(currentIndex, () => {
  if (show.value) loadAttachment()
})

const handleKeyDown = (event: KeyboardEvent) => {
  if (!show.value) return

  if (event.key === 'ArrowLeft') return previousAttachment()
  if (event.key === 'ArrowRight') return nextAttachment()
  if (event.key === 'Escape') return closeViewer()
}

onMounted(() => window.addEventListener('keydown', handleKeyDown))
onUnmounted(() => {
  previewRequest?.abort()
  window.removeEventListener('keydown', handleKeyDown)
  releasePreview()
})
</script>
