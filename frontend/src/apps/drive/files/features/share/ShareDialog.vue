<template>
  <BottomSheet
    v-if="isPhone"
    :open="open"
    :title="__('Share')"
    @update:open="setOpen"
    @after-leave="emit('after-leave')"
  >
    <div class="px-4 pb-8">
      <ShareDialogHeader :node="state.node.value" :placeholders="placeholders" />
      <ShareBody v-model:picked="picked" :state="state" :allow-public-links="allowPublicLinks" />
      <ShareDialogFooter
        class="mt-5 border-t border-outline-gray-1 pt-4"
        :address="address"
        :caption="caption"
        :placeholders="placeholders"
        @done="open = false"
      />
    </div>
  </BottomSheet>
  <Dialog
    v-else
    :open="open"
    :title="__('Share')"
    size="xl"
    @update:open="setOpen"
    @after-leave="emit('after-leave')"
  >
    <div class="-mx-1 -mt-2 px-1">
      <ShareDialogHeader :node="state.node.value" :placeholders="placeholders" />
      <ShareBody
        v-model:picked="picked"
        :state="state"
        :allow-public-links="allowPublicLinks"
        autofocus-picker
      />
    </div>
    <template #actions>
      <ShareDialogFooter
        :address="address"
        :caption="caption"
        :placeholders="placeholders"
        @done="open = false"
      />
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { useMediaQuery } from '@vueuse/core'
import { BottomSheet, Dialog } from 'frappe-ui'
import { computed, onMounted, ref, watch } from 'vue'

import { driveNodeRoute } from '@/apps/drive'
import { DRIVE_ROLES, type DriveNode } from '@/apps/drive/client/types'
import { confirm } from '@/platform/feedback'
import { useSession } from '@/platform/session'
import { translate as __ } from '@/platform/translation'
import { useWorkspace } from '@/platform/workspace'

import { useLocationTitle, useRoots } from '../../internal/locations'
import type { ShareReads } from './opening'
import ShareBody from './ShareBody.vue'
import ShareDialogFooter from './ShareDialogFooter.vue'
import ShareDialogHeader from './ShareDialogHeader.vue'
import { accessLossMessage } from './shareFormat'
import { isOpen } from './shareModel'
import { useShare } from './useShare'

const props = defineProps<{
  node: string
  known?: DriveNode
  reads?: ShareReads
}>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ 'after-leave': []; changed: [value: boolean] }>()

const isPhone = useMediaQuery('(max-width: 767px)')
const picked = ref(0)
const session = useSession()
const { workspaceName, allowPublicLinks, refreshWorkspace } = useWorkspace()
const state = useShare(props.node, {
  me: session.user.value?.id,
  confirmLoss: (after) => {
    const suiteAdmin = !!session.capabilities.value.suiteAdmin
    if (suiteAdmin && after >= DRIVE_ROLES.edit) return Promise.resolve(true)
    return confirm({
      title: __('Change your own access?'),
      message: accessLossMessage(after, state.node.value?.kind ?? 'file', suiteAdmin),
      confirmLabel: __('Change'),
      destructive: true,
    })
  },
  roots: useRoots(),
  workspace: workspaceName,
  placeTitle: useLocationTitle(),
  known: props.known,
  reads: props.reads,
})
const placeholders = computed(() => !state.loadError.value)

async function setOpen(next: boolean) {
  if (next || !picked.value || (await confirmDiscard())) open.value = next
}

function confirmDiscard() {
  return confirm({
    title:
      picked.value === 1
        ? __('Discard 1 person?')
        : __('Discard {0} people?', [String(picked.value)]),
    message: __('They haven’t been added yet.'),
    confirmLabel: __('Discard'),
    destructive: true,
  })
}

const address = computed(() => {
  const current = state.node.value
  if (!current) return null

  const { name, title, kind } = current
  return driveNodeRoute(name, title, kind === 'root' ? 'folder' : kind).path
})
const caption = computed(() =>
  allowPublicLinks.value && isOpen(state.sections.value?.public ?? null)
    ? __('Opens for anyone on the web')
    : __('Opens for people with access'),
)

onMounted(() => {
  void state.load()
  void refreshWorkspace?.()
})
watch(state.changed, (value) => value && emit('changed', true))
</script>
