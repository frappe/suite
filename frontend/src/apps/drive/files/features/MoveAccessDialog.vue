<template>
  <Dialog v-model:open="open" :title="title" size="md">
    <div v-if="change" class="space-y-3">
      <template v-if="rows.length">
        <p :id="headingId" class="text-base text-ink-gray-5">
          {{ restoring ? __('Access after restoring') : __('Access after moving') }}
        </p>
        <ul :aria-labelledby="headingId" class="max-h-96 overflow-y-auto overscroll-contain">
          <li v-for="row in shown" :key="row.key" class="flex h-11 items-center gap-3">
            <Avatar
              v-if="row.icon === PRINCIPAL_ICONS.user"
              size="xl"
              :image="row.image ?? undefined"
              :label="row.label"
              class="shrink-0"
            />
            <span
              v-else
              class="flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-gray-2 text-ink-gray-6"
              aria-hidden="true"
            >
              <span :class="[row.icon, 'size-4']" />
            </span>
            <span class="min-w-0 flex-1 truncate text-base text-ink-gray-8" :title="row.label">
              {{ row.label }}
            </span>
            <span class="shrink-0 text-base text-ink-gray-5">{{ row.access }}</span>
          </li>
          <li v-if="shown.length < rows.length" class="flex h-9 items-center">
            <Button
              variant="ghost"
              class="ms-[34px] text-ink-gray-6"
              :label="__('See {0} more', [rows.length - shown.length])"
              @click="expanded = true"
            />
          </li>
        </ul>
      </template>
      <p v-for="note in notes" :key="note" class="text-p-base text-ink-gray-7">{{ note }}</p>
    </div>
    <template #actions>
      <div class="flex justify-end gap-2">
        <Button :label="__('Cancel')" @click="open = false" />
        <Button
          variant="solid"
          theme="gray"
          :label="restoring ? __('Restore') : __('Move')"
          @click="confirmMove"
        />
      </div>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { Avatar, Button, Dialog } from 'frappe-ui'
import { computed, ref, useId, watch } from 'vue'

import { principalKind } from '@/apps/drive/client/grants'
import { useSession } from '@/platform/session'
import { translate as __ } from '@/platform/translation'

import type { MoveAccessChange, MoveAccessRow } from './folderPicker'
import { abilityLabel } from './share/shareModel'

const SHOWN_AT_FIRST = 2
const PRINCIPAL_ICONS: Record<ReturnType<typeof principalKind>, string> = {
  user: 'lucide-user',
  group: 'lucide-users',
  general: 'lucide-building-2',
  public: 'lucide-globe',
  link: 'lucide-link',
}

const props = defineProps<{
  change: MoveAccessChange | null
  destination: string
  restoring?: boolean
}>()
const emit = defineEmits<{ confirm: [] }>()
const open = defineModel<boolean>('open', { required: true })
const headingId = useId()
const me = useSession().user
const expanded = ref(false)
watch(open, () => (expanded.value = false))

const title = computed(() =>
  props.restoring
    ? __('Restore to “{0}”?', [props.destination])
    : __('Move to “{0}”?', [props.destination]),
)
const rows = computed(() => {
  if (!props.change) return []
  const { gains, losses, own, newOwner } = props.change
  const gaining = new Set(gains.map((row) => row.principal))
  const losing = new Set(losses.map((row) => row.principal))
  const others = [...gains, ...losses.filter((row) => !gaining.has(row.principal))].map((row) => ({
    key: row.principal,
    label: row.label,
    image: row.person?.user_image,
    icon: PRINCIPAL_ICONS[principalKind(row.principal)],
    access:
      gaining.has(row.principal) && losing.has(row.principal)
        ? mixedAccess(row)
        : accessLabel(row.role, row.sameRole, losing.has(row.principal)),
  }))
  const you = own && {
    key: 'you',
    label: __('You'),
    image: me.value?.avatar,
    icon: PRINCIPAL_ICONS.user,
    access: accessLabel(own.role, own.sameRole, own.loses),
  }
  const owner = newOwner && {
    key: 'owner',
    label: newOwner.full_name,
    image: newOwner.user_image,
    icon: PRINCIPAL_ICONS.user,
    access: __('Owner'),
  }
  const isPerson = (row: (typeof others)[number]) => row.icon === PRINCIPAL_ICONS.user
  return [you, ...others.filter((row) => !isPerson(row)), owner, ...others.filter(isPerson)].filter(
    (row) => !!row,
  )
})
const shown = computed(() => (expanded.value ? rows.value : rows.value.slice(0, SHOWN_AT_FIRST)))
const notes = computed(() => {
  const { newOwner, changesClosedItems } = props.change ?? {}
  return [
    newOwner && __('Only {0} or an admin can move it out.', [newOwner.full_name]),
    changesClosedItems && __('Access to restricted items inside will change.'),
  ].filter((note): note is string => !!note)
})

function mixedAccess(row: MoveAccessRow): string {
  if (row.variesByItem) return __('Varies by item')
  if (principalKind(row.principal) === 'link') return __('Varies by link')
  return accessLabel(row.role, false, false)
}

function accessLabel(role: number, sameRole: boolean, loses: boolean): string {
  if (!role) return __('No access')
  if (!sameRole) return abilityLabel(role)
  return loses
    ? __('{0} for less time', [abilityLabel(role)])
    : __('{0} for longer', [abilityLabel(role)])
}

function confirmMove() {
  open.value = false
  emit('confirm')
}
</script>
