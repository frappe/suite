<script setup lang="ts">
import { onKeyStroke, useIntersectionObserver } from '@vueuse/core'
import { Button, LoadingIndicator, toast } from 'frappe-ui'
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'

import type { DocumentPanel, DocumentSession, DocumentVersion } from '@/apps/drive'
import type { VersionRestored } from '@/platform/collab'
import { restoredByOther } from '@/platform/collab/restoreNotices'
import { translate as __ } from '@/platform/translation'

import CommentList from './comments/CommentList.vue'
import type { CommentNoun, ThreadPlaces } from './comments/places'
import type { DocumentComments } from './comments/useDocumentComments'
import { useDocumentPanel } from './versions/useDocumentPanel'
import VersionList from './versions/VersionList.vue'
import VersionNameForm from './versions/VersionNameForm.vue'

const props = defineProps<{
  session: DocumentSession
  canComment: boolean
  canEditDocument: boolean
  canShare: boolean
  canRestoreVersion: boolean
  canSaveVersion: boolean
  isRestoringVersion: boolean
  previewedVersion: DocumentVersion | null
  comments: DocumentComments
  places: ThreadPlaces | null
  saveFirst: () => Promise<void>
  noun: CommentNoun
  draftLabel?: string
}>()

const panel = defineModel<DocumentPanel | null>('panel', { required: true })
const emit = defineEmits<{
  closed: [panel: DocumentPanel]
  restoreVersion: [version: DocumentVersion]
  downloadVersion: [version: DocumentVersion]
  back: []
  commentSent: []
  'update:previewedVersion': [version: DocumentVersion | null]
}>()
const openThread = defineModel<string | null>('openThread', { default: null })
const litThread = defineModel<string | null>('litThread', { default: null })

const { lists, loadVersions, loadMoreVersions, saveVersion, renameVersion } = useDocumentPanel(
  props.session,
)

const isSavingVersion = ref(false)
const isNamingVersion = ref(false)
const versionName = ref('')
const versionNameForm = ref<{ focus(): void } | null>(null)
const commentList = ref<InstanceType<typeof CommentList> | null>(null)

const isCommentsPanel = computed(() => panel.value === 'comments')
const title = computed(() => (isCommentsPanel.value ? 'Comments' : 'Versions'))
const hasNoVersions = computed(() => !lists.versions.length)
const noVersionsNote = computed(() => {
  if (lists.isLoading) {
    return __('Loading…')
  }

  return __('No versions yet.')
})
const showsVersionName = computed(() => isNamingVersion.value && panel.value === 'versions')
const versionRename = computed(() => (props.canSaveVersion ? renameShownVersion : undefined))
const versionsEnd = useTemplateRef<HTMLElement>('versionsEnd')
const isVersionsEndShown = ref(false)
const canLoadMoreVersions = computed(
  () => isVersionsEndShown.value && !!lists.versionsCursor && !lists.isLoadingMore,
)
let triedCursor: string | null = null

useIntersectionObserver(
  versionsEnd,
  ([entry]) => {
    isVersionsEndShown.value = entry?.isIntersecting ?? false
    if (!isVersionsEndShown.value) {
      triedCursor = null
    }
  },
  { rootMargin: '200px' },
)

watch(canLoadMoreVersions, (canLoad) => {
  if (!canLoad || lists.versionsCursor === triedCursor) {
    return
  }

  triedCursor = lists.versionsCursor
  void loadMoreVersions()
})

watch(
  panel,
  (kind) => {
    if (kind === 'versions') {
      void loadVersions()
    }

    if (kind !== 'versions') {
      stopNamingVersion()
      isVersionsEndShown.value = false
      triedCursor = null
    }
  },
  { immediate: true },
)

onKeyStroke(
  'Escape',
  (event) => {
    const isOverlayOpen = document.querySelector('[role="dialog"], [role="menu"], [role="listbox"]')
    if (!event.defaultPrevented && props.previewedVersion && !isOverlayOpen) {
      emit('back')
    }
  },
  { target: document },
)

watch(
  () => props.previewedVersion,
  () => {
    if (!versionName.value.trim()) {
      stopNamingVersion()
    }
  },
)

function closePanel() {
  const closed = panel.value
  panel.value = null
  if (closed) {
    emit('closed', closed)
  }
}

async function startNamingVersion() {
  isNamingVersion.value = true
  await nextTick()
  versionNameForm.value?.focus()
}

async function nameVersion() {
  emit('update:previewedVersion', null)
  panel.value = 'versions'
  await nextTick()
  await startNamingVersion()
}

function stopNamingVersion() {
  isNamingVersion.value = false
  versionName.value = ''
}

async function saveNamedVersion() {
  const label = versionName.value.trim()
  if (!label) {
    stopNamingVersion()
    return
  }

  isSavingVersion.value = true
  let isSaved = false
  try {
    isSaved = await saveVersion(label, props.saveFirst)
  } finally {
    isSavingVersion.value = false
  }

  if (isSaved) {
    stopNamingVersion()
    return
  }

  await nextTick()
  versionNameForm.value?.focus()
}

async function renameShownVersion(version: DocumentVersion, label: string) {
  const renamed = await renameVersion(version, label)
  if (renamed && props.previewedVersion?.seq === version.seq) {
    emit('update:previewedVersion', renamed)
  }

  return !!renamed
}

async function startDocumentComment() {
  panel.value = 'comments'
  await nextTick()
  await commentList.value?.startDocumentComment()
}

async function tellRestoredByOther(restored: VersionRestored) {
  void loadVersions()
  if (props.noun !== 'spreadsheet') {
    toast.info(await restoredByOther(restored, props.noun))
  }
}

defineExpose({
  reloadVersions: loadVersions,
  nameVersion,
  startDocumentComment,
  tellRestoredByOther,
})
</script>

<template>
  <Transition
    enter-active-class="md:transition-[width] md:duration-150 md:ease-in-out"
    enter-from-class="md:!w-0"
    leave-active-class="md:transition-[width] md:duration-150 md:ease-in-out"
    leave-to-class="md:!w-0"
  >
    <aside
      v-if="panel"
      :aria-label="title"
      data-document-side-panel
      class="absolute bottom-0 right-0 top-0 z-20 w-full overflow-hidden border-l border-outline-gray-1 bg-surface-elevation-1 md:static md:box-content md:w-80 md:shrink-0 md:bg-surface-base"
    >
      <div v-if="isCommentsPanel" class="flex h-full w-full flex-col md:w-80 md:p-2">
        <div
          class="flex min-h-12 items-center justify-between border-b pl-7 pr-4 md:min-h-0 md:border-b-0 md:pb-1 md:pl-3 md:pr-1.5"
        >
          <h2 class="text-lg-semibold md:text-base-medium md:text-ink-gray-8">
            {{ title }}
          </h2>
          <Button
            icon="lucide-x"
            :aria-label="__('Close panel')"
            variant="ghost"
            @click="closePanel"
          />
        </div>
        <div
          class="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 [scrollbar-width:none] md:px-1 md:pb-2 md:pt-0.5 [&::-webkit-scrollbar]:hidden"
        >
          <CommentList
            ref="commentList"
            v-model:open-thread="openThread"
            v-model:lit-thread="litThread"
            :threads="comments.threads.value"
            :read-at="comments.readAt.value"
            :node="session.nodeId"
            :places
            :can-comment
            :can-edit-document
            :can-share
            :actions="comments.actions"
            :drafts="comments.drafts"
            :noun
            :draft-label
            @sent="emit('commentSent')"
          />
        </div>
      </div>
      <div v-else class="flex h-full w-full flex-col md:w-80">
        <div
          class="flex min-h-12 items-center justify-between border-b pl-7 pr-4 md:min-h-0 md:border-b-0 md:px-4 md:pb-3 md:pt-4"
        >
          <h2 class="text-lg-semibold md:text-base-medium md:text-ink-gray-8">
            {{ title }}
          </h2>
          <Button
            variant="ghost"
            icon="lucide-x"
            :aria-label="__('Close panel')"
            class="-me-2"
            @click="closePanel"
          />
        </div>
        <div class="min-h-0 flex-1 overflow-y-auto pb-2">
          <VersionList
            :previewed="previewedVersion"
            :versions="lists.versions"
            :can-restore="canRestoreVersion"
            :is-restoring="isRestoringVersion"
            :can-save-version="canSaveVersion"
            :is-naming-current="showsVersionName"
            :rename="versionRename"
            @update:previewed="(shown) => emit('update:previewedVersion', shown)"
            @restore="emit('restoreVersion', $event)"
            @download="emit('downloadVersion', $event)"
            @save-version="nameVersion"
          >
            <template #current>
              <VersionNameForm
                v-if="showsVersionName"
                ref="versionNameForm"
                v-model="versionName"
                class="min-w-0 flex-1"
                :label="__('Version name')"
                :is-saving="isSavingVersion"
                @save="saveNamedVersion"
                @cancel="stopNamingVersion"
              />
            </template>
          </VersionList>
          <p v-if="hasNoVersions" class="px-4 pt-4 text-p-sm text-ink-gray-5">
            {{ noVersionsNote }}
          </p>
          <div v-if="lists.versionsCursor" ref="versionsEnd" class="flex justify-center py-2">
            <LoadingIndicator v-if="lists.isLoadingMore" class="size-4 text-ink-gray-5" />
          </div>
        </div>
      </div>
    </aside>
  </Transition>
</template>
