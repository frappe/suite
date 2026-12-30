<template>
  <Dialog v-model:open="open" :title="title" size="md">
    <div v-if="change" class="space-y-3">
      <section v-for="group in groups" :key="group.heading" class="space-y-1">
        <h3 v-if="groups.length > 1" class="text-base-medium text-ink-gray-7">
          {{ group.heading }}
        </h3>
        <ul class="-my-1 max-h-72 overflow-y-auto overscroll-contain">
          <li v-for="row in group.rows" :key="row.principal" class="flex h-11 items-center gap-3">
            <Avatar
              v-if="row.person"
              size="xl"
              :image="row.person.user_image ?? undefined"
              :label="row.label"
              class="shrink-0"
            />
            <span
              v-else
              class="flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-gray-2 text-ink-gray-6"
              aria-hidden="true"
            >
              <span :class="[PRINCIPAL_ICONS[principalKind(row.principal)], 'size-4']" />
            </span>
            <span class="min-w-0 flex-1 truncate text-base text-ink-gray-8" :title="row.label">
              {{ row.label }}
            </span>
            <span class="shrink-0 text-base text-ink-gray-5">
              {{ row.sameRole ? group.sameRole : abilityLabel(row.role) }}
            </span>
          </li>
        </ul>
      </section>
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
import { computed } from 'vue'

import { principalKind, roleLabel } from '@/apps/drive/client/grants'
import { translate as __ } from '@/platform/translation'

import type { MoveAccessChange } from './folderPicker'
import { abilityLabel } from './share/shareModel'

const PRINCIPAL_ICONS: Record<ReturnType<typeof principalKind>, string> = {
  user: 'lucide-user',
  group: 'lucide-users',
  general: 'lucide-building-2',
  public: 'lucide-globe',
  link: 'lucide-link',
}

const props = defineProps<{ change: MoveAccessChange | null; restoring?: boolean }>()
const emit = defineEmits<{ confirm: [] }>()
const open = defineModel<boolean>('open', { required: true })

const title = computed(() => {
  const { gains, losses, own } = props.change ?? {}
  if (gains?.length) return __('More people will get access')
  if (losses?.length) return __('Some people will have less access')
  return own ? __('Your access will change') : __('Access will change')
})
const groups = computed(() => {
  const { gains = [], losses = [] } = props.change ?? {}
  return [
    { heading: __('More access'), sameRole: __('For longer'), rows: gains },
    { heading: __('Less access'), sameRole: __('For less time'), rows: losses },
  ].filter((group) => group.rows.length)
})
const notes = computed(() => {
  const { newOwner, changesClosedItems } = props.change ?? {}
  return [
    ownAccess(),
    newOwner &&
      __('This will belong to {0}. Only they or an admin can move it out of their files.', [
        newOwner,
      ]),
    changesClosedItems && __('Access to restricted items inside will change too.'),
  ].filter((note): note is string => !!note)
})

function ownAccess(): string | null {
  const own = props.change?.own
  if (!own) return null
  if (own.sameRole)
    return own.loses
      ? __("You'll have access for less time.")
      : __("You'll have access for longer.")
  return own.role > 0
    ? __("You'll have {0} access.", [__(roleLabel(own.role))])
    : __("You'll no longer have access.")
}

function confirmMove() {
  open.value = false
  emit('confirm')
}
</script>
