<template>
  <div
    ref="tile"
    class="relative flex flex-col overflow-hidden rounded-6 bg-surface-base text-ink-gray-8"
    :data-content-share="share.name"
  >
    <div
      class="flex h-10 shrink-0 items-center border-b border-outline-gray-1"
      :class="[isInStrip ? 'gap-1 px-1' : 'gap-2 px-3', { 'pointer-events-auto': isPinned }]"
    >
      <span class="size-4 min-w-0 text-ink-gray-6" :class="icon" aria-hidden="true" />
      <span class="min-w-0 flex-1 truncate text-base font-medium" :title="share.title">
        {{ share.title || __('Untitled') }}
      </span>
      <Badge
        v-if="isEncryptedCall && !isInStrip"
        variant="subtle"
        theme="amber"
        size="sm"
        :label="__('Not end-to-end encrypted')"
      />
      <Button
        v-if="interactive && !isPinned"
        size="sm"
        variant="ghost"
        :icon="isInStrip ? 'lucide-maximize-2' : 'lucide-pin'"
        :tooltip="isInStrip ? __('Show in main area') : __('Pin document')"
        :aria-label="isInStrip ? __('Show in main area') : __('Pin document')"
        @click="togglePin"
      />
      <Button
        v-if="interactive && controller?.canStop.value"
        size="sm"
        variant="subtle"
        :icon="isPinned ? undefined : 'lucide-x'"
        :label="__('Stop sharing')"
        :tooltip="isPinned ? undefined : __('Stop sharing')"
        @click="controller.stop()"
      />
      <template v-if="isPinned && interactive">
        <Dropdown
          v-if="followOptions.length"
          :options="followOptions"
          :portal-to="isFullscreen ? (tile ?? undefined) : undefined"
          align="end"
        >
          <Button
            v-if="followedPeer"
            size="sm"
            variant="ghost"
            :tooltip="__('Following {0}', [followedPeer.name])"
            :aria-label="__('Following {0}', [followedPeer.name])"
          >
            <MeetAvatar :image="followedPeer.avatar" :label="followedPeer.name" size="xs" />
          </Button>
          <Button
            v-else
            size="sm"
            variant="ghost"
            icon="lucide-eye"
            :tooltip="__('Follow someone\'s view')"
            :aria-label="__('Follow someone\'s view')"
          />
        </Dropdown>
        <Dropdown
          :options="moreOptions"
          :portal-to="isFullscreen ? (tile ?? undefined) : undefined"
          align="end"
        >
          <Button
            size="sm"
            variant="ghost"
            icon="lucide-ellipsis"
            :tooltip="__('More actions')"
            :aria-label="__('More actions')"
          />
        </Dropdown>
      </template>
    </div>
    <div
      class="relative flex min-h-0 flex-1"
      :data-content-share-document="share.name"
      :inert="!isPinned || !interactive || undefined"
    >
      <component
        :is="surface"
        v-if="surface && session"
        :key="session.nodeId"
        :session="session"
        focused
        :follow="followedUser"
        class="h-full min-h-0 w-full min-w-0"
        @update:follow="followedUser = $event"
      />
      <div v-else-if="failure" class="m-auto max-w-sm px-6 text-center" role="status">
        <span class="lucide-lock-keyhole mx-auto block size-6 text-ink-gray-5" aria-hidden="true" />
        <p class="mt-2 text-p-sm text-ink-gray-6">{{ failure }}</p>
      </div>
      <div
        v-else
        class="m-auto text-sm text-ink-gray-5"
        role="status"
        :aria-label="__('Opening document')"
      >
        <span class="lucide-loader-circle size-5 animate-spin" aria-hidden="true" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useEventListener } from '@vueuse/core'
import { Badge, Button, type DropdownOption, type DropdownOptions } from 'frappe-ui'
import {
  computed,
  h,
  inject,
  nextTick,
  onBeforeUnmount,
  ref,
  shallowRef,
  watch,
  type Component,
} from 'vue'

import {
  driveNodeRoute,
  openDocumentSession,
  rememberDriveLink,
  type DocumentSession,
} from '@/apps/drive'
import { DOCUMENT_TYPES_KEY } from '@/platform/contracts'
import { Dropdown, toast } from '@/platform/feedback'
import { translate as __ } from '@/platform/translation'
import { TransportError } from '@/platform/transport'

import { useContentShare, type ContentShare } from '../composables/useContentShare'
import { useE2EEState } from '../composables/useE2EEState'
import { useMeetingStage } from '../composables/useMeetingStage'
import MeetAvatar from './MeetAvatar.vue'

const props = withDefaults(
  defineProps<{
    share: ContentShare
    pinned: boolean
    interactive?: boolean
  }>(),
  { interactive: true },
)

const controller = useContentShare()
const stage = useMeetingStage()
const grid = stage?.grid
const isEncryptedCall = useE2EEState().isContextReady
const documentTypes = inject(DOCUMENT_TYPES_KEY, [])
const tile = ref<HTMLElement | null>(null)
const isFullscreen = ref(false)
const session = shallowRef<DocumentSession | null>(null)
const surface = shallowRef<Component | null>(null)
const failure = ref('')
let opening = 0

const ICONS = new Map([
  ['Writer Document', 'lucide-file-text'],
  ['Sheet', 'lucide-sheet'],
  ['Presentation', 'lucide-presentation'],
  ['Drawing', 'lucide-pen-tool'],
])
const icon = computed(() => ICONS.get(props.share.content_doctype) ?? 'lucide-file')
type FollowablePeer = { id: string; name: string; avatar?: string | null }
const followedUser = ref<string | null>(null)
watch(
  () => props.share.name,
  () => {
    followedUser.value = controller?.isSharer.value ? null : props.share.sharer
  },
  { immediate: true },
)
const localUserId = computed(() => {
  const local = stage?.local?.value
  return local?.user_id ? String(local.user_id) : null
})
const followablePeers = computed(() => {
  const byId = new Map<string, FollowablePeer>()
  const participants = stage?.participants?.value
  if (!participants && !controller?.isSharer.value && props.share.sharer) {
    byId.set(props.share.sharer, { id: props.share.sharer, name: props.share.sharer_name })
  }
  for (const participant of Object.values(participants ?? {})) {
    if (!participant.user_id || participant.is_guest || participant.user_id === localUserId.value)
      continue
    byId.set(participant.user_id, {
      id: participant.user_id,
      name: participant.user_name || participant.user_id,
      avatar: participant.avatar,
    })
  }
  return [...byId.values()]
})
watch(followablePeers, (peers) => {
  if (followedUser.value && !peers.some((peer) => peer.id === followedUser.value)) {
    followedUser.value = null
  }
})
const followedPeer = computed(() =>
  followablePeers.value.find((peer) => peer.id === followedUser.value),
)
const isPinned = computed(
  () => isFullscreen.value || (grid ? grid.isOnStage('content', props.share.name) : props.pinned),
)
const isInStrip = computed(
  () =>
    !isPinned.value &&
    !!grid?.pinnedTiles.value.some(
      (tile) => tile.type === 'content' && tile.id === props.share.name,
    ),
)
function avatarOf(peer: FollowablePeer) {
  return () => h(MeetAvatar, { image: peer.avatar, label: peer.name, size: 'xs' })
}
const followOptions = computed((): DropdownOptions => {
  if (!followablePeers.value.length) return []
  const followed = followedPeer.value
  const others = followablePeers.value
    .filter((peer) => peer.id !== followed?.id)
    .map((peer) => ({
      label: peer.name,
      description: peer.id === props.share.sharer ? __('Sharing') : undefined,
      slots: { prefix: avatarOf(peer) },
      onClick: () => (followedUser.value = peer.id),
    }))
  if (!followed) return [{ group: __('Follow view'), options: others }]
  const current = {
    group: __('Following'),
    hideLabel: true,
    options: [
      {
        label: __('Following {0}', [followed.name]),
        description: followed.id === props.share.sharer ? __('Sharing') : undefined,
        slots: {
          prefix: avatarOf(followed),
          suffix: () =>
            h(
              'span',
              {
                class:
                  'ml-auto inline-flex h-6 items-center rounded-3 border border-outline-gray-3 px-2 text-xs text-ink-gray-8',
              },
              __('Stop'),
            ),
        },
        onClick: () => (followedUser.value = null),
      },
    ],
  }
  return others.length ? [current, { group: __('Switch to'), options: others }] : [current]
})
const moreOptions = computed(() => {
  const options: DropdownOption[] = [
    {
      icon: isFullscreen.value ? 'lucide-minimize-2' : 'lucide-maximize-2',
      label: isFullscreen.value ? __('Exit fullscreen') : __('Fullscreen'),
      onClick: () => void toggleFullscreen(),
    },
    {
      icon: 'lucide-external-link',
      label: __('Open in a new tab'),
      onClick: openInTab,
    },
    {
      icon: 'lucide-pin-off',
      label: __('Unpin document'),
      onClick: togglePin,
    },
  ]
  if ((grid?.pinnedTiles.value.length ?? 0) > 1) {
    options.push({
      icon: 'lucide-pin-off',
      label: __('Unpin all'),
      onClick: unpinAll,
    })
  }
  if (controller?.isSharer.value && props.share.granted) {
    options.unshift(
      props.share.role === 'edit'
        ? {
            icon: 'lucide-eye',
            label: __('Switch to view only'),
            onClick: () => void controller.setRole('view'),
          }
        : {
            icon: 'lucide-pencil',
            label: __('Allow everyone to edit'),
            onClick: () => void controller.setRole('edit'),
          },
    )
  }
  return options
})

useEventListener(document, 'fullscreenchange', () => {
  isFullscreen.value = !!tile.value && document.fullscreenElement === tile.value
})

async function toggleFullscreen() {
  const el = tile.value
  if (!el) return
  try {
    if (document.fullscreenElement === el) {
      await document.exitFullscreen()
    } else {
      await el.requestFullscreen()
    }
  } catch (err) {
    toast.error(err instanceof Error ? err.message : __('Failed to toggle fullscreen'))
  }
}

function present(next: DocumentSession | null, nextSurface: Component | null) {
  const previous = session.value
  session.value = next
  surface.value = nextSurface
  if (previous && previous !== next) void nextTick(() => previous.dispose())
}

function openInTab() {
  window.open(driveNodeRoute(props.share.node, props.share.title).path, '_blank', 'noopener')
}

function leaveFullscreen() {
  if (tile.value && document.fullscreenElement === tile.value) {
    void document.exitFullscreen?.().catch(() => {})
  }
}

function unpinAll() {
  leaveFullscreen()
  grid?.unpinAll()
}

function togglePin() {
  if (!grid) return
  if (isPinned.value) {
    leaveFullscreen()
    grid.unpinTile('content', props.share.name)
  } else grid.spotlight('content', props.share.name)
}

watch(
  [() => props.share.node, () => props.share.role, () => props.share.token],
  ([node, role, token], previous) => {
    if (token) rememberDriveLink(token, node)
    const nodeChanged = node !== previous?.[0]
    const roleChanged = role !== previous?.[1]
    const tokenChanged = token !== previous?.[2]
    const refused = Boolean(failure.value) || session.value?.state.value === 'Refused'
    if (nodeChanged) {
      void openShared()
      return
    }
    if (!roleChanged && !tokenChanged) return
    if (!session.value || !surface.value || refused) {
      if (roleChanged || token) void openShared()
      return
    }
    void session.value.refreshAccess(token ?? undefined)
  },
  { immediate: true },
)

async function openShared() {
  const node = props.share.node
  const request = ++opening
  present(null, null)
  failure.value = ''
  const definition = documentTypes.find(
    (type) => type.focusable && type.contentDoctype === props.share.content_doctype,
  )
  if (!definition) {
    failure.value = __('This document can’t be shown in a call')
    return
  }
  try {
    const opened = await openDocumentSession(node)
    const loaded = await definition.loadSurface().catch((reason: unknown) => {
      opened.dispose()
      throw reason
    })
    if (request !== opening) {
      opened.dispose()
      return
    }
    present(opened, loaded)
  } catch (reason) {
    if (request !== opening) return
    failure.value =
      reason instanceof TransportError && [401, 403, 404, 410].includes(reason.status)
        ? __('Ask {0} for access to see this document', [props.share.sharer_name])
        : __('Could not open this document')
  }
}

onBeforeUnmount(() => {
  if (tile.value && document.fullscreenElement === tile.value) {
    void document.exitFullscreen?.().catch(() => {})
  }
  opening += 1
  present(null, null)
})
</script>
