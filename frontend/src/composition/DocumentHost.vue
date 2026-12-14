<script lang="ts">
import type { Component } from 'vue'

import { filePreviewSurface, type DocumentSession } from '@/apps/drive'
import type { DocumentTypeDefinition } from '@/platform/contracts'

export const FILE_CONTENT_DOCTYPE = 'File'

export async function selectDocumentSurface(
  session: DocumentSession,
  definitions: readonly DocumentTypeDefinition[],
): Promise<Component | null> {
  if (session.contentDoctype === FILE_CONTENT_DOCTYPE) return filePreviewSurface
  const definition = definitions.find(
    (candidate) => candidate.contentDoctype === session.contentDoctype,
  )
  return definition ? definition.loadSurface() : null
}
</script>

<script setup lang="ts">
import { Button } from 'frappe-ui'
import { computed, defineAsyncComponent, inject, onBeforeUnmount, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import {
  downloadDriveDocument,
  DriveDocumentHeaderSkeleton,
  driveNodeRoute,
  DriveUnlockScreen,
  openingLocation as historyOpeningLocation,
  opensFile as historyOpensFile,
  holdsDriveLink,
  isDriveLocked,
  isDriveNodeLocked,
  openDocumentSession,
} from '@/apps/drive'
import { documentTypes, findDocumentType } from '@/composition/documentRegistry'
import { GUEST_FRAME_KEY, type GuestFrame } from '@/platform/contracts'
import { describeFailure } from '@/platform/open-failure'
import {
  mentionedBy as historyMentionedBy,
  openingTitle as historyOpeningTitle,
  newDocumentType,
  usePageIcon,
  usePageTitle,
} from '@/platform/page-meta'
import { useHideRail } from '@/platform/rail'
import { getCookieSessionUser } from '@/platform/session'
import { TransportError } from '@/platform/transport'

const route = useRoute()
const router = useRouter()

const session = shallowRef<DocumentSession | null>(null)
const surface = shallowRef<Component | null>(null)
const loading = shallowRef(true)
const error = shallowRef('')

const locked = shallowRef(false)

const guestFrame = inject(GUEST_FRAME_KEY, null)

const reopen = shallowRef(0)
let openedThroughLink = false

const FORBIDDEN = 403
const NOT_FOUND = 404
const GONE = 410
const REFUSAL_STATUSES = [FORBIDDEN, NOT_FOUND, GONE]
let opening = 0

const nodeId = computed(() => String(route.params.node ?? ''))

const openingTitle = computed(() =>
  nodeId.value ? historyOpeningTitle(router.options.history.state) : null,
)
const openingLocation = computed(() =>
  nodeId.value ? historyOpeningLocation(router.options.history.state) : null,
)

const opensFilePreview = computed(
  () => !!nodeId.value && historyOpensFile(router.options.history.state),
)
useHideRail(() => loading.value && !opensFilePreview.value)

const openingEditor = computed(() => {
  const contentDoctype = nodeId.value && newDocumentType(router.options.history.state)
  const load = contentDoctype && findDocumentType(contentDoctype)?.loadOpeningEditor
  return load ? defineAsyncComponent(load) : null
})

usePageTitle(() => session.value?.title.value ?? '')
usePageIcon(() => {
  const contentDoctype = session.value?.contentDoctype
  return contentDoctype ? findDocumentType(contentDoctype)?.icon : undefined
})

function downloadDocument() {
  if (session.value) return downloadDriveDocument(session.value)
}

const refused = computed(
  () => session.value?.state.value === 'Refused' || (session.value?.access.value.role ?? 0) < 10,
)

const mentionedBy = computed(() => {
  void route.fullPath
  return historyMentionedBy(router.options.history.state)
})

watch(
  [nodeId, reopen],
  async ([node]) => {
    const request = ++opening
    openedThroughLink = !!node && holdsDriveLink(node)
    error.value = ''
    locked.value = false
    const keep = !!node && !!surface.value && session.value?.contentDoctype === FILE_CONTENT_DOCTYPE
    if (!keep) {
      present(null, null)
      loading.value = true
    }

    if (!node) {
      error.value = 'This document link is incomplete.'
      loading.value = false
      return
    }

    try {
      const opened = await openDocumentSession(node)
      const selected = await selectDocumentSurface(opened, documentTypes).catch(
        (reason: unknown) => {
          opened.dispose()
          throw reason
        },
      )
      if (request !== opening) {
        opened.dispose()
        return
      }

      present(opened, selected)
      await replaceDecorativeSlug(opened)
    } catch (reason) {
      if (request !== opening) return
      present(null, null)
      if (isDriveLocked(reason)) {
        locked.value = true
        return
      }
      if (
        guestFrame &&
        reason instanceof TransportError &&
        [401, 403, 404, 410].includes(reason.status)
      ) {
        refuseGuest(guestFrame)
        return
      }

      if (reason instanceof TransportError && REFUSAL_STATUSES.includes(reason.status)) {
        if (getCookieSessionUser()) forgetNode(node)
        return
      }

      error.value = failureMessage(reason)
    } finally {
      if (request === opening) loading.value = false
    }
  },
  { immediate: true },
)

watch(
  () => session.value?.state.value,
  async (state, before) => {
    if (state !== 'Refused' || before !== 'Active' || !session.value) return
    const request = opening
    const lapsed = session.value
    const lockedAgain = await isDriveNodeLocked(lapsed.nodeId)
    if (request !== opening) return
    if (!lockedAgain) {
      forgetNode(lapsed.nodeId)
      if (guestFrame) refuseGuest(guestFrame)
      return
    }
    opening += 1
    present(null, null)
    loading.value = false
    locked.value = true
  },
)

watch([() => session.value?.title.value, () => route.name], () => {
  if (session.value?.nodeId === nodeId.value) {
    void replaceDecorativeSlug(session.value)
  }
})

function present(next: DocumentSession | null, nextSurface: Component | null) {
  const previous = session.value
  session.value = next
  surface.value = nextSurface
  if (previous !== next) previous?.dispose()
}

function refuseGuest(frame: GuestFrame) {
  if (openedThroughLink) frame.reportUnavailableLink()
  else frame.requireSignIn()
}

function forgetNode(node: string) {
  for (const type of documentTypes) {
    type.forgetNode?.(node)
  }
}

function failureMessage(reason: unknown) {
  if (reason instanceof TransportError) {
    const statusMessage = describeFailure(reason.status)
    if (statusMessage) {
      return statusMessage
    }
  }

  if (reason instanceof Error) {
    return reason.message
  }

  return 'This document could not be opened.'
}

function handleRetry() {
  reopen.value += 1
}

async function replaceDecorativeSlug(opened: DocumentSession) {
  if (route.name !== 'document-host') return
  const destination = { ...driveNodeRoute(opened.nodeId, opened.title.value), query: route.query }
  if (router.resolve(destination).path !== route.path) await router.replace(destination)
}

onBeforeUnmount(() => {
  opening += 1
  session.value?.dispose()
})
</script>

<template>
  <div class="flex h-full min-h-0 w-full min-w-0 overflow-hidden bg-surface-base text-ink-gray-8">
    <div v-if="loading" class="flex min-w-0 flex-1 flex-col">
      <DriveDocumentHeaderSkeleton
        :title="session?.title.value || openingTitle || undefined"
        :location="openingLocation || undefined"
      />
      <component :is="openingEditor" v-if="openingEditor" :node="nodeId" />
    </div>

    <DriveUnlockScreen v-else-if="locked" :node="nodeId" @unlocked="reopen += 1" />

    <div v-else-if="error" class="m-auto max-w-md px-6 text-center">
      <span class="lucide-circle-alert mx-auto block size-6 text-ink-gray-5" aria-hidden="true" />
      <h1 class="mt-3 text-lg-semibold">{{ __('Could not open this document') }}</h1>
      <p class="mt-1 text-p-sm text-ink-gray-6">{{ error }}</p>
      <Button v-if="nodeId" class="mt-4" :label="__('Try again')" @click="handleRetry" />
    </div>

    <div v-else-if="refused" class="m-auto max-w-md px-6 text-center">
      <span class="lucide-lock-keyhole mx-auto block size-6 text-ink-gray-5" aria-hidden="true" />
      <h1 class="mt-3 text-lg-semibold">{{ __('You don’t have access to this document.') }}</h1>
      <p v-if="mentionedBy" class="mt-1 text-p-sm text-ink-gray-6">
        {{ __('Ask {0} to share it.', [mentionedBy]) }}
      </p>
    </div>

    <component
      :is="surface"
      v-else-if="surface && session"
      :key="session.nodeId"
      :session="session"
      class="h-full min-h-0 w-full min-w-0 overflow-hidden"
    />

    <div v-else class="m-auto max-w-md px-6 text-center">
      <span class="lucide-file-question mx-auto block size-6 text-ink-gray-5" aria-hidden="true" />
      <h1 class="mt-3 text-lg-semibold">{{ __('No preview') }}</h1>
      <p class="mt-1 text-p-sm text-ink-gray-6">
        {{ __('This file type cannot be previewed here.') }}
      </p>
      <Button
        class="mt-4"
        :label="__('Download')"
        icon-left="lucide-download"
        @click="downloadDocument"
      />
    </div>
  </div>
</template>
