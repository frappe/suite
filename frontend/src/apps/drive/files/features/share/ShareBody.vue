<template>
  <div class="flex flex-col gap-5 text-base text-ink-gray-8">
    <p v-if="isGuest" class="text-p-base text-ink-gray-7">
      {{ __('Guests cannot share items.') }}
    </p>
    <LoadFailed
      v-else-if="state.loadError.value"
      :title="__('Could not load who has access')"
      :retry="() => state.load()"
    />
    <p v-else-if="node && !state.canManage.value" class="text-p-base text-ink-gray-7">
      {{
        __('You can no longer share this item. Only people who can manage it see who has access.')
      }}
    </p>
    <template v-else>
      <SharePicker
        v-if="node"
        v-model:picked="picked"
        class="flex-1"
        :node-kind="node.kind"
        :disabled="state.isPending(PICKER)"
        :autofocus="autofocusPicker"
        :allow-public-links="allowPublicLinks"
        :share="share"
      />
      <Skeleton v-else class="h-7 w-full" aria-hidden="true" />
      <ErrorMessage v-if="state.errors.get(PICKER)" :message="state.errors.get(PICKER)" />
      <div
        v-if="state.notice.value && state.canUndo.value"
        class="flex items-center gap-3 rounded-4 bg-surface-gray-2 py-1 pl-3 pr-1"
      >
        <p role="status" class="min-w-0 flex-1 py-1 text-p-sm text-ink-gray-7">
          {{ state.notice.value }}
        </p>
        <Button
          variant="ghost"
          :label="__('Undo')"
          :loading="state.isPending(UNDO_ROW)"
          @click="state.undoRemove()"
        />
      </div>
      <p
        v-else-if="state.notice.value"
        role="status"
        class="rounded-4 bg-surface-gray-2 px-3 py-2 text-p-sm text-ink-gray-7"
      >
        {{ state.notice.value }}
      </p>
      <ErrorMessage v-if="state.errors.get(UNDO_ROW)" :message="state.errors.get(UNDO_ROW)" />

      <section :aria-label="__('Who has access')">
        <div class="mb-1 flex h-7 items-center justify-between gap-3">
          <h3 class="text-base-medium">{{ __('Who has access') }}</h3>
          <Button
            v-if="sections?.links && allowPublicLinks"
            icon-left="lucide-link"
            variant="ghost"
            :label="__('Create link')"
            @click="creatingLink = true"
          />
        </div>
        <p
          v-if="sections?.links && !allowPublicLinks"
          role="note"
          class="mb-1 flex items-center gap-1.5 text-p-sm text-ink-gray-5"
        >
          <span class="lucide-info size-4 shrink-0" aria-hidden="true" />
          {{ __('Public links are turned off for this workspace.') }}
        </p>
        <ul v-if="!sections" :aria-label="__('Loading who has access')">
          <li v-for="index in 3" :key="index" :class="ROW_CLASS">
            <div class="flex h-[60px] items-center gap-3">
              <Skeleton class="size-8 shrink-0 rounded-full" />
              <div class="min-w-0 flex-1">
                <p class="text-p-base-medium"><Skeleton class="inline-block h-3.5 w-36" /></p>
                <p class="mt-0.5 text-sm"><Skeleton class="inline-block h-3 w-52" /></p>
              </div>
              <Skeleton class="h-7 w-20 shrink-0" />
            </div>
          </li>
        </ul>
        <ul v-else>
          <li
            v-for="row in rows"
            :key="row.key"
            :class="[ROW_CLASS, { 'opacity-60': isMuted(row) }]"
          >
            <div class="flex h-[60px] items-center gap-3">
              <Avatar
                v-if="row.type === 'owner' || (row.type !== 'general' && row.kind === 'user')"
                size="xl"
                :image="personImage(row)"
                :label="rowName(row)"
                class="shrink-0"
              />
              <span
                v-else
                class="flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-gray-2 text-ink-gray-6"
                aria-hidden="true"
              >
                <span :class="[rowIcon(row), 'size-4']" />
              </span>
              <div class="min-w-0 flex-1">
                <div class="flex min-w-0 items-center gap-1.5">
                  <p class="truncate text-p-base-medium">{{ rowName(row) }}</p>
                  <Badge
                    v-if="rowPerson(row)?.is_guest"
                    :label="__('Guest')"
                    theme="gray"
                    variant="subtle"
                    size="sm"
                    class="shrink-0"
                  />
                </div>
                <div class="mt-0.5 flex min-w-0 items-center gap-1.5 text-sm text-ink-gray-5">
                  <span class="truncate">{{ rowDescription(row) }}</span>
                  <span
                    v-if="sourceTitle(row)"
                    class="max-w-[45%] shrink-0 truncate rounded-3 bg-surface-gray-2 px-1.5 py-0.5 text-xs"
                    :title="sourceDetail(row)"
                  >
                    {{ __('via {0}', [sourceTitle(row)]) }}
                  </span>
                </div>
              </div>
              <Switch
                v-if="
                  row.type === 'general' &&
                  row.kind === 'public' &&
                  !isPaused(row) &&
                  showsPublicSwitch(row.access)
                "
                size="sm"
                class="shrink-0"
                :model-value="isOpen(row.access)"
                :aria-label="publicName()"
                :disabled="state.isPending(PUBLIC)"
                @update:model-value="(enabled) => state.setPublic(enabled)"
              />
              <template v-else-if="changesRole(row)">
                <Button
                  v-if="linkUrl(row)"
                  icon="lucide-copy"
                  variant="ghost"
                  class="shrink-0"
                  :aria-label="__('Copy link: {0}', [rowDescription(row)])"
                  @click="copyLink(linkUrl(row))"
                />
                <Dropdown :options="rowOptions(row)" align="end">
                  <Button
                    variant="ghost"
                    icon-right="lucide-chevron-down"
                    class="shrink-0 justify-end"
                    :aria-label="__('Access for {0}: {1}', [rowName(row), rowValue(row)])"
                    :loading="state.isPending(rowPrincipal(row))"
                  >
                    {{ rowValue(row) }}
                  </Button>
                </Dropdown>
              </template>
              <template v-else>
                <span class="shrink-0 px-2 text-base text-ink-gray-6">{{ rowValue(row) }}</span>
                <Dropdown v-if="hasMenu(row)" :options="rowOptions(row)" align="end">
                  <Button
                    icon="lucide-ellipsis"
                    variant="ghost"
                    class="shrink-0"
                    :aria-label="__('More for {0}', [rowName(row)])"
                    :loading="state.isPending(rowPrincipal(row))"
                  />
                </Dropdown>
              </template>
            </div>
            <form
              v-if="editing?.key === row.key && (allowPublicLinks || !opensToPublic(row))"
              class="flex items-center gap-2 pb-3 pl-11"
              @submit.prevent="save(row)"
            >
              <Password
                v-if="editing.mode === 'password'"
                :model-value="password"
                class="min-w-0 flex-1"
                :placeholder="__('New password')"
                :aria-label="__('Link password')"
                autocomplete="new-password"
                @update:model-value="password = $event ?? ''"
              />
              <DatePicker
                v-else
                v-model="day"
                class="min-w-0 flex-1"
                :placeholder="__('Expiry date')"
                :aria-label="__('Access expiry date')"
              />
              <Button :label="__('Cancel')" @click="closeEditor" />
              <Button
                type="submit"
                :label="__('Save')"
                :loading="state.isPending(rowPrincipal(row))"
                :disabled="!ready"
              />
            </form>
            <ErrorMessage
              v-if="state.errors.get(rowPrincipal(row))"
              class="pb-2 pl-11"
              :message="state.errors.get(rowPrincipal(row))"
            />
          </li>
        </ul>
        <p v-if="addedBy" class="mt-2 flex items-center gap-2 text-p-sm text-ink-gray-5">
          <Avatar size="xs" :image="addedBy.user_image ?? undefined" :label="addedBy.full_name" />
          {{ __('Added by {0}', [addedBy.full_name]) }}
        </p>
      </section>
      <ShareLinkDialog
        v-if="allowPublicLinks && creatingLink && node"
        v-model:open="creatingLink"
        :state="state"
        :node-kind="node.kind"
      />
    </template>
  </div>
</template>

<script setup lang="ts">
import {
  Avatar,
  Badge,
  Button,
  DatePicker,
  Dropdown,
  ErrorMessage,
  Password,
  Skeleton,
  Switch,
  type DropdownItem,
  type DropdownOption,
} from 'frappe-ui'
import { computed, ref, watch } from 'vue'

import {
  GENERAL,
  PUBLIC,
  roleLabel,
  type DriveGrant,
  type PrincipalAccess,
  type PrincipalKind,
} from '@/apps/drive/client/grants'
import type { DrivePerson } from '@/apps/drive/client/types'
import { confirm } from '@/platform/feedback'
import { LoadFailed } from '@/platform/load-failed'
import { useSession } from '@/platform/session'
import { translate as __ } from '@/platform/translation'

import { copyLink, formatDay, stampDay } from './shareFormat'
import ShareLinkDialog from './ShareLinkDialog.vue'
import { roleMenu } from './shareMenu'
import {
  abilityLabel,
  isOpen,
  isPublicFromAncestor,
  type GeneralAccess,
  type InheritedRow,
  type LocalRow,
  type PickedPerson,
} from './shareModel'
import SharePicker from './SharePicker.vue'
import { PICKER, UNDO_ROW, type ShareState } from './useShare'

const props = withDefaults(
  defineProps<{ state: ShareState; autofocusPicker?: boolean; allowPublicLinks?: boolean }>(),
  { allowPublicLinks: true },
)
const session = useSession()
const isGuest = computed(() => session.capabilities.value.member === false)
const picked = defineModel<number>('picked', { default: 0 })
const node = computed(() => props.state.node.value)
const sections = computed(() => props.state.sections.value)
const creatingLink = ref(false)
const ROW_CLASS =
  'relative before:absolute before:left-11 before:right-0 before:top-0 before:border-t before:border-outline-gray-1 first:before:border-0'
const publicFromAncestor = computed(() => !!sections.value && isPublicFromAncestor(sections.value))

const addedBy = computed(() => {
  const owner = node.value?.owner
  return owner && sections.value && owner.id !== sections.value.owner?.id ? owner : null
})

type UnifiedRow =
  | {
      type: 'general'
      key: string
      kind: 'public' | 'general'
      principal: string
      access: GeneralAccess
    }
  | { type: 'local'; key: string; kind: PrincipalKind; grantRow: LocalRow }
  | { type: 'inherited'; key: string; kind: PrincipalKind; inherited: InheritedRow; source: string }
  | { type: 'owner'; key: string; person: DrivePerson }

const rows = computed<UnifiedRow[]>(() => {
  const current = sections.value
  if (!current) return []
  const result: UnifiedRow[] = []
  if (current.public && (props.allowPublicLinks || current.public.state !== 'off'))
    result.push({
      type: 'general',
      key: PUBLIC,
      kind: 'public',
      principal: PUBLIC,
      access: current.public,
    })
  result.push({
    type: 'general',
    key: GENERAL,
    kind: 'general',
    principal: GENERAL,
    access: current.organization,
  })
  for (const kind of ['link', 'group', 'user'] as const) {
    for (const grantRow of [...(current.links ?? []), ...current.people].filter(
      (entry) => entry.kind === kind,
    )) {
      result.push({ type: 'local', key: `local:${grantRow.grant.principal}`, kind, grantRow })
    }
    for (const part of current.inherited) {
      part.rows.forEach((inherited, index) => {
        if (inherited.kind === kind)
          result.push({
            type: 'inherited',
            key: `inherited:${part.node}:${index}`,
            kind,
            inherited,
            source: part.title,
          })
      })
    }
  }
  if (current.owner) result.push({ type: 'owner', key: 'owner', person: current.owner })
  const rank = (row: UnifiedRow) =>
    row.type === 'owner' ? 0 : { user: 1, group: 2, general: 3, public: 4, link: 5 }[row.kind]
  return result.sort((a, b) => rank(a) - rank(b))
})

const editing = ref<{ key: string; mode: 'expiry' | 'password' } | null>(null)
const day = ref('')
const password = ref('')
const ready = computed(() => (editing.value?.mode === 'password' ? !!password.value : !!day.value))

function rowPrincipal(row: UnifiedRow): string {
  if (row.type === 'general') return row.principal
  if (row.type === 'local') return row.grantRow.grant.principal
  if (row.type === 'inherited') return row.inherited.entry.grant.principal
  return row.person.id
}

function rowName(row: UnifiedRow): string {
  if (row.type === 'owner') return row.person.full_name
  if (row.kind === 'link') return __('Anyone with this link')
  if (row.kind === 'public') return publicName()
  return props.state.label(rowPrincipal(row))
}

function publicName(): string {
  return __('Public on the web')
}

function rowPerson(row: UnifiedRow): DrivePerson | undefined {
  if (row.type === 'owner') return row.person
  if (row.type === 'local') return row.grantRow.grant.person
  if (row.type === 'inherited') return row.inherited.entry.grant.person
  return undefined
}

function personImage(row: UnifiedRow): string | undefined {
  return rowPerson(row)?.user_image ?? undefined
}

function rowIcon(row: UnifiedRow): string {
  if (row.type === 'owner') return 'lucide-user'
  return {
    public: 'lucide-globe',
    general: 'lucide-building-2',
    link: 'lucide-link',
    group: 'lucide-users',
    user: 'lucide-user',
  }[row.kind]
}

function higherAccess(row: UnifiedRow): PrincipalAccess | null {
  if (row.type === 'local') return row.grantRow.higher
  if (row.type === 'inherited') return row.inherited.access
  if (row.type === 'general' && row.access.state === 'local') return row.access.row.higher
  return null
}

function sourceDetail(row: UnifiedRow): string {
  const access = higherAccess(row)
  const title = sourceTitle(row)
  const place = access?.source_title
  return place && place !== title ? __('{0} on {1}', [title, place]) : title
}

function sourceTitle(row: UnifiedRow): string {
  const access = higherAccess(row)
  if (access?.source_principal && access.source_principal !== rowPrincipal(row))
    return access.source_principal === GENERAL
      ? __('Everyone')
      : props.state.label(access.source_principal)
  if (access) return access.source_title ?? ''
  if (row.type !== 'general') return ''
  if (row.access.state === 'inherited') return row.access.entry.source_title
  if (row.access.state === 'expired') return row.access.entry?.source_title ?? ''
  return ''
}

function rowDescription(row: UnifiedRow): string {
  if (row.type === 'owner') return row.person.email ?? __('Owns this item')
  if (isPaused(row)) return __('Paused — public links are off')
  if (row.type === 'general') {
    if (row.kind === 'public' && row.access.state === 'denied')
      return __('Public access blocked here')
    return generalDescription(row)
  }
  const grant = row.type === 'local' ? row.grantRow.grant : row.inherited.entry.grant
  if (row.type === 'local' && row.grantRow.denied) return __('Denied here')
  if (row.type === 'local' && row.grantRow.expired)
    return __('Expired {0}', [formatDay(grant.expires_on ?? '')])
  if (row.type === 'local' && row.grantRow.higher) return sharedHere(grant)
  if (row.kind === 'user') {
    const email = grant.person?.email
    if (!grant.expires_on) return email ?? ''
    const until = formatDay(grant.expires_on)
    return email ? __('{0} · Until {1}', [email, until]) : __('Until {0}', [until])
  }
  if (row.kind === 'group')
    return grant.expires_on ? __('Group · Until {0}', [formatDay(grant.expires_on)]) : __('Group')
  const details = [
    grant.expires_on ? __('Until {0}', [formatDay(grant.expires_on)]) : __('No expiry'),
  ]
  if (grant.has_password) details.push(__('Password set'))
  if (grant.sent_to) details.push(__('Sent to {0}', [grant.sent_to]))
  return details.join(' · ')
}

function sharedHere(grant: DriveGrant): string {
  const role = __(roleLabel(grant.role))
  return grant.expires_on
    ? __('Shared here as {0} until {1}', [role, formatDay(grant.expires_on)])
    : __('Shared here as {0}', [role])
}

function generalRole(access: Extract<GeneralAccess, { state: 'local' | 'inherited' }>): number {
  return access.state === 'local' ? access.row.grant.role : access.entry.grant.role
}

function generalDescription(row: Extract<UnifiedRow, { type: 'general' }>): string {
  const access = row.access
  if (access.state === 'off') return row.kind === 'public' ? __('Not public') : __('Not shared')
  if (access.state === 'denied') return row.kind === 'public' ? __('Not public') : __('Denied here')
  if (access.state === 'expired') return expiredDescription(access)
  if (row.kind === 'public') return publicReach()
  if (access.state === 'local' && access.row.higher) return sharedHere(access.row.grant)
  return abilityLabel(generalRole(access))
}

function publicReach(): string {
  return node.value?.kind === 'folder'
    ? __('Anyone can view everything in it')
    : __('Anyone on the internet can view')
}

function expiredDescription(access: Extract<GeneralAccess, { state: 'expired' }>): string {
  const expired = __('Expired {0}', [formatDay(access.row.grant.expires_on ?? '')])
  if (!access.entry) return expired
  return __('{0} · {1} inherited', [expired, __(roleLabel(access.entry.grant.role))])
}

function showsPublicSwitch(access: GeneralAccess): boolean {
  return props.allowPublicLinks && !publicFromAncestor.value && access.state !== 'denied'
}

function rowValue(row: UnifiedRow): string {
  if (row.type === 'owner') return __('Owner')
  if (isPaused(row)) return __('Paused')
  if (row.type === 'general') {
    if (row.access.state === 'off') return __('No access')
    if (row.access.state === 'denied') return row.kind === 'public' ? __('Blocked') : __('Denied')
    if (row.access.state === 'expired') return __('Expired')
    const role = higherAccess(row)?.role ?? generalRole(row.access)
    return row.kind === 'public' ? __('On') : __(roleLabel(role))
  }
  if (row.type === 'inherited') return __(roleLabel(row.inherited.access.role))
  if (row.grantRow.denied) return __('Denied')
  if (row.grantRow.expired) return __('Expired')
  return __(roleLabel(row.grantRow.higher?.role ?? row.grantRow.grant.role))
}

function opensToPublic(row: UnifiedRow): boolean {
  return (
    (row.type === 'general' && row.kind === 'public') ||
    (row.type !== 'owner' && row.kind === 'link')
  )
}

function isPaused(row: UnifiedRow): boolean {
  if (props.allowPublicLinks || !opensToPublic(row)) return false
  if (row.type === 'general')
    return row.access.state === 'local' || row.access.state === 'inherited'
  if (row.type === 'local') return !row.grantRow.denied && !row.grantRow.expired
  return row.type === 'inherited' && row.inherited.entry.grant.role > 0
}

function isMuted(row: UnifiedRow): boolean {
  return (
    isPaused(row) ||
    (row.type === 'general' && row.access.state === 'expired') ||
    (row.type === 'local' && row.grantRow.expired)
  )
}

function changesRole(row: UnifiedRow): boolean {
  if (isPaused(row)) return false
  if (row.type === 'local') return !row.grantRow.denied && !row.grantRow.expired
  return (
    row.type === 'general' &&
    row.kind === 'general' &&
    (row.access.state === 'off' || row.access.state === 'local')
  )
}

function linkUrl(row: UnifiedRow): string {
  return (row.type === 'local' && row.kind === 'link' && row.grantRow.grant.url) || ''
}

function hasMenu(row: UnifiedRow): boolean {
  if (isPaused(row) || (!props.allowPublicLinks && opensToPublic(row)))
    return rowOptions(row).length > 0
  return (
    row.type === 'general' ||
    row.type === 'local' ||
    (row.type === 'inherited' && row.inherited.deniable)
  )
}

function rowOptions(row: UnifiedRow): DropdownItem[] {
  if (!props.allowPublicLinks && opensToPublic(row)) return removalWhileOff(row)
  if (row.type === 'general') return generalOptions(row)
  if (row.type === 'inherited') return [denyOption(rowPrincipal(row))]
  if (row.type === 'owner') return []
  return localOptions(row)
}

function removalWhileOff(row: UnifiedRow): DropdownItem[] {
  if (row.type === 'inherited') return row.inherited.deniable ? [denyOption(rowPrincipal(row))] : []
  if (row.type === 'local' && row.kind === 'link') {
    if (row.grantRow.denied)
      return [
        {
          label: __('Remove deny'),
          icon: 'lucide-x',
          theme: 'red',
          onClick: () => void props.state.remove(row.grantRow),
        },
      ]
    return [
      {
        label: __('Delete link'),
        icon: 'lucide-trash-2',
        theme: 'red',
        onClick: () =>
          void (row.grantRow.expired ? props.state.remove(row.grantRow) : deleteLink(row.grantRow)),
      },
    ]
  }
  if (row.type !== 'general' || row.access.state === 'off') return []
  const access = row.access
  if (access.state === 'inherited')
    return [
      {
        label: __('Block public access here'),
        icon: 'lucide-ban',
        onClick: () => void props.state.deny(PUBLIC),
      },
    ]
  return [
    {
      label: access.state === 'denied' ? __('Remove block') : __('Remove'),
      icon: 'lucide-x',
      theme: 'red',
      onClick: () =>
        void (access.state === 'local'
          ? props.state.setPublic(false)
          : props.state.remove(access.row)),
    },
  ]
}

function generalOptions(row: Extract<UnifiedRow, { type: 'general' }>): DropdownItem[] {
  const access = row.access
  if (row.kind === 'public' && (access.state === 'inherited' || access.state === 'local'))
    return [
      {
        label: __('Block public access here'),
        icon: 'lucide-ban',
        onClick: () => void props.state.deny(PUBLIC),
      },
    ]
  if (access.state === 'inherited') return [denyOption(row.principal)]
  if (access.state === 'denied')
    return [{ label: __('Allow again'), onClick: () => void props.state.allowAgain(access.row) }]
  if (access.state === 'expired')
    return [
      { label: __('Remove'), theme: 'red', onClick: () => void props.state.remove(access.row) },
    ]
  const current = access.state === 'local' ? access.row.grant.role : 0
  const roles = roleMenu(row.kind, node.value?.kind ?? 'document', current, (role) =>
    props.state.setGeneral(row.principal, role),
  )
  if (!current) return [roles]
  const remove: DropdownOption = {
    label: __('Remove'),
    icon: 'lucide-x',
    theme: 'red',
    onClick: () => void props.state.setGeneral(row.principal, null),
  }
  const deny = access.state === 'local' && access.row.deniable ? [denyOption(row.principal)] : []
  return [roles, { group: 'Remove', hideLabel: true, options: [...deny, remove] }]
}

function denyOption(principal: string): DropdownOption {
  return {
    label: __('Deny access here'),
    icon: 'lucide-ban',
    onClick: () => void props.state.deny(principal),
  }
}

function localOptions(row: Extract<UnifiedRow, { type: 'local' }>): DropdownItem[] {
  const grantRow = row.grantRow
  const grant = grantRow.grant
  if (grantRow.denied)
    return [{ label: __('Allow again'), onClick: () => void props.state.allowAgain(grantRow) }]
  if (grantRow.expired)
    return [
      {
        label: row.kind === 'link' ? __('Delete link') : __('Remove'),
        theme: 'red',
        onClick: () => void props.state.remove(grantRow),
      },
    ]
  const expiry = expiryOptions(row)
  const link = row.kind === 'link' ? linkOptions(row) : []
  const removal = removalOptions(row)
  return [
    roleMenu(
      grant.person?.is_guest ? 'guest' : row.kind,
      node.value?.kind ?? 'document',
      grant.role,
      (role) => props.state.setRole(grantRow, role),
    ),
    { group: 'Expiry', hideLabel: true, options: expiry },
    ...(link.length ? [{ group: 'Link', hideLabel: true, options: link }] : []),
    { group: 'Remove', hideLabel: true, options: removal },
  ]
}

function expiryOptions(row: Extract<UnifiedRow, { type: 'local' }>): DropdownOption[] {
  const grant = row.grantRow.grant
  const options: DropdownOption[] = [
    {
      label: grant.expires_on ? __('Change expiry') : __('Set expiry'),
      icon: 'lucide-calendar',
      onClick: () => edit(row, 'expiry'),
    },
  ]
  if (grant.expires_on)
    options.push({
      label: __('Remove expiry'),
      icon: 'lucide-calendar-x',
      onClick: () => void props.state.setExpiry(row.grantRow, null),
    })
  return options
}

function linkOptions(row: Extract<UnifiedRow, { type: 'local' }>): DropdownOption[] {
  const grantRow = row.grantRow
  const grant = grantRow.grant
  const options: DropdownOption[] = []
  options.push({
    label: grant.has_password ? __('Change password') : __('Set password'),
    icon: 'lucide-lock',
    onClick: () => edit(row, 'password'),
  })
  if (grant.has_password)
    options.push({
      label: __('Remove password'),
      icon: 'lucide-lock-open',
      onClick: () => void props.state.setPassword(grantRow, null),
    })
  options.push({
    label: __('Get new URL'),
    icon: 'lucide-refresh-cw',
    onClick: () => void rotate(grantRow),
  })
  return options
}

function removalOptions(row: Extract<UnifiedRow, { type: 'local' }>): DropdownOption[] {
  const grantRow = row.grantRow
  if (row.kind === 'link')
    return [
      {
        label: __('Delete link'),
        icon: 'lucide-trash-2',
        theme: 'red',
        onClick: () => void deleteLink(grantRow),
      },
    ]
  const options: DropdownOption[] = [
    ...(grantRow.deniable ? [denyOption(grantRow.grant.principal)] : []),
    {
      label: __('Remove'),
      icon: 'lucide-x',
      theme: 'red',
      onClick: () => void props.state.remove(grantRow),
    },
  ]
  if (node.value?.kind === 'folder' || node.value?.kind === 'root')
    options.push({
      label: __('Remove here and inside'),
      icon: 'lucide-folder-x',
      theme: 'red',
      onClick: () => void removeInside(row),
    })
  return options
}

async function deleteLink(row: LocalRow) {
  if (
    !(await confirm({
      title: __('Delete this link?'),
      message: __("Anyone using this link loses access. This can't be undone."),
      confirmLabel: __('Delete link'),
      destructive: true,
    }))
  )
    return
  await props.state.remove(row)
}

async function removeInside(row: Extract<UnifiedRow, { type: 'local' }>) {
  const name = rowName(row)
  if (
    !(await confirm({
      title: __('Remove {0} from everything inside?', [name]),
      message: __(
        "{0} loses access to this folder and to everything inside it that was shared with them. This can't be undone.",
        [name],
      ),
      confirmLabel: __('Remove'),
      destructive: true,
    }))
  )
    return
  await props.state.remove(row.grantRow, true)
}

function edit(row: UnifiedRow, mode: 'expiry' | 'password') {
  if (row.type !== 'local') return
  day.value = stampDay(row.grantRow.grant.expires_on)
  password.value = ''
  editing.value = { key: row.key, mode }
}

function closeEditor() {
  password.value = ''
  editing.value = null
}

watch(
  () => props.allowPublicLinks,
  (allowed) => {
    if (allowed) return
    creatingLink.value = false
    if (editing.value?.key.startsWith('local:$LINK:')) closeEditor()
  },
)

async function save(row: UnifiedRow) {
  if (row.type !== 'local' || !editing.value) return
  if (!props.allowPublicLinks && opensToPublic(row)) {
    closeEditor()
    return
  }
  if (editing.value.mode === 'password') {
    const typed = password.value
    password.value = ''
    await props.state.setPassword(row.grantRow, typed)
  } else await props.state.setExpiry(row.grantRow, day.value)
  if (!props.state.errors.get(rowPrincipal(row))) closeEditor()
}

async function rotate(row: LocalRow) {
  if (
    !(await confirm({
      title: __('Get a new URL?'),
      message: __('The old URL stops working.'),
      confirmLabel: __('Get new URL'),
    }))
  )
    return
  const url = await props.state.rotate(row)
  if (url) await copyLink(url, __('New link copied'))
}

async function share(
  people: PickedPerson[],
  role: number,
  notify: boolean,
): Promise<PickedPerson[]> {
  for (const person of people) props.state.rememberName(person.principal, person.name)
  const principals: string[] = []
  const invites: string[] = []
  for (const person of people)
    (person.kind === 'email' ? invites : principals).push(person.principal)
  const left = new Set(await props.state.add(principals, role, notify, invites))
  return people.filter((person) => left.has(person.principal))
}
</script>
