<template>
  <DashboardLayout
    area="admin"
    :breadcrumbs="[{ label: __('Security') }]"
    :loading="overview.status === 'pending'"
  >
    <template #actions>
      <template v-if="isPolicyDirty">
        <Button
          variant="subtle"
          :label="__('Discard')"
          :disabled="updatePolicy.isPending"
          @click="discardPolicy"
        />
        <Button
          variant="solid"
          :label="__('Save')"
          :aria-label="__('Save security policy')"
          :loading="updatePolicy.isPending"
          @click="savePolicy"
        />
      </template>
    </template>
    <template #loading>
      <div class="w-full space-y-10 pb-10" aria-hidden="true" inert>
        <section class="space-y-4">
          <Skeleton class="h-12 w-full rounded-4" />
          <Skeleton class="h-12 w-full rounded-4" />
        </section>
        <DashboardRowsSkeleton />
      </div>
    </template>

    <LoadFailed
      v-if="overview.status === 'error'"
      :title="__('Could not load security settings')"
      :retry="() => overview.refetch()"
    />

    <div v-if="overview.data" class="flex w-full flex-col gap-6 pb-10">
      <section class="border-b border-outline-gray-2 pb-4" :aria-label="__('Policy')">
        <div class="divide-y divide-outline-gray-1">
          <SettingsRow
            :title="__('Requirement')"
            :description="__('Who must sign in with a passkey or authenticator app.')"
          >
            <div
              class="inline-flex rounded-8 bg-surface-gray-2 p-0.5"
              role="group"
              :aria-label="__('Requirement')"
            >
              <button
                v-for="option in policyOptions"
                :key="option.value"
                type="button"
                class="h-6 rounded-6 px-3 text-sm font-medium transition-colors"
                :class="
                  selectedPolicy === option.value
                    ? 'bg-surface-white text-ink-gray-9 shadow-sm'
                    : 'text-ink-gray-6 hover:text-ink-gray-8'
                "
                :aria-pressed="selectedPolicy === option.value"
                @click="selectedPolicy = option.value"
              >
                {{ option.label }}
              </button>
            </div>
          </SettingsRow>

          <SettingsRow
            v-if="selectedPolicy !== 'Optional'"
            :title="__('Grace period')"
            :description="__('Time to set up a method before sign-in is blocked.')"
          >
            <Select
              v-model="selectedGraceDays"
              class="w-36"
              :options="graceOptions"
              :aria-label="__('Grace period')"
            />
          </SettingsRow>
        </div>

        <Alert
          v-if="selectedPolicy !== 'Optional' && isPolicyDirty"
          class="mt-3"
          theme="amber"
          :title="affectedSummary"
          :description="
            __(
              'Save your own recovery codes first. A sole Admin who loses every method and code needs verified site-operator recovery.',
            )
          "
        />
        <ErrorMessage class="mt-3" :message="policyError" />
      </section>

      <section class="space-y-3" :aria-label="__('Members')">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="text-base-semibold text-ink-gray-8">{{ __('Members') }}</h2>
          <div
            v-if="overview.data.users.length"
            class="flex flex-wrap items-center gap-1"
            role="group"
            :aria-label="__('Filter members')"
          >
            <button
              v-for="filter in filterOptions"
              :key="filter.value"
              type="button"
              class="inline-flex h-6 items-center gap-1.5 rounded-full border px-2.5 text-sm font-medium transition-colors"
              :class="
                memberFilter === filter.value
                  ? 'border-ink-gray-9 bg-ink-gray-9 text-ink-white'
                  : 'border-outline-gray-2 bg-surface-white text-ink-gray-7 hover:bg-surface-gray-1'
              "
              :aria-pressed="memberFilter === filter.value"
              @click="memberFilter = filter.value"
            >
              <span>{{ filter.label }}</span>
              <span
                class="tabular-nums"
                :class="memberFilter === filter.value ? 'opacity-70' : 'text-ink-gray-5'"
                >{{ filter.count }}</span
              >
            </button>
          </div>
        </div>

        <List
          v-if="filteredMembers.length"
          class="-mx-3 list-row-px-3 [--_list-row-height:3.5rem] sm:[--_list-row-height:2.75rem]"
          :columns="{
            base: ['minmax(0,1fr)', '7.5rem', '2rem'],
            sm: ['minmax(0,1fr)', 'minmax(0,1.2fr)', '11rem', '3rem'],
          }"
        >
          <ListHeader>
            <ListHeaderCell>{{ __('User') }}</ListHeaderCell>
            <ListHeaderCell class="max-sm:hidden">{{ __('Email') }}</ListHeaderCell>
            <ListHeaderCell>{{ __('Status') }}</ListHeaderCell>
            <ListHeaderCell
              ><span class="sr-only">{{ __('Actions') }}</span></ListHeaderCell
            >
          </ListHeader>
          <ListRows v-slot="{ item: member }" :items="filteredMembers" row-key="name">
            <ListRow :value="member.name">
              <ListCell>
                <Avatar :label="member.full_name" size="sm" />
                <div class="ml-3 min-w-0">
                  <div class="flex min-w-0 items-center gap-1.5">
                    <p class="truncate text-base text-ink-gray-8">{{ member.full_name }}</p>
                    <Tooltip v-if="member.is_admin" :text="__('Admin')">
                      <span
                        class="lucide-shield-check size-3.5 shrink-0 text-ink-gray-5"
                        role="img"
                        :aria-label="__('Admin')"
                      />
                    </Tooltip>
                  </div>
                  <p class="truncate text-p-sm text-ink-gray-5 sm:hidden">{{ member.email }}</p>
                </div>
              </ListCell>
              <ListCell class="max-sm:hidden">
                <span class="truncate text-base text-ink-gray-6">{{ member.email }}</span>
              </ListCell>
              <ListCell>
                <Tooltip
                  v-if="member.state === 'in_grace' && member.grace_deadline"
                  :text="formatFullDate(member.grace_deadline)"
                >
                  <span
                    class="inline-flex items-center gap-1.5 text-sm font-medium text-ink-amber-3"
                  >
                    <span class="lucide-clock size-3.5 shrink-0" aria-hidden="true" />
                    <span class="truncate">{{
                      __('Due {0}', [formatShortDate(member.grace_deadline)])
                    }}</span>
                  </span>
                </Tooltip>
                <Badge v-else :label="stateLabel(member.state)" :theme="stateTheme(member.state)" />
              </ListCell>
              <ListCell class="justify-end" @click.stop>
                <Dropdown
                  v-if="canResetMember(member.name)"
                  :options="memberActions(member)"
                  align="end"
                >
                  <Button
                    variant="ghost"
                    icon="lucide-ellipsis"
                    :label="__('Actions for {0}', [member.email])"
                  />
                </Dropdown>
              </ListCell>
            </ListRow>
          </ListRows>
        </List>
        <div
          v-else-if="overview.data.users.length"
          class="py-10 text-center text-sm text-ink-gray-5"
        >
          {{ __('No members match this filter') }}
        </div>
        <div v-else class="flex flex-col items-center gap-1 py-16 text-center">
          <span class="lucide-users size-6 text-ink-gray-4" aria-hidden="true" />
          <p class="text-base font-medium text-ink-gray-7">{{ __('No members yet') }}</p>
        </div>
      </section>
    </div>

    <Dialog
      v-model:open="resetDialogOpen"
      :title="resetResult ? __('Recovery link') : __('Reset two-factor authentication')"
      :icon="resetResult ? 'lucide-key-round' : 'lucide-shield-alert'"
      :theme="resetResult ? undefined : 'red'"
      :dismissible="!resetUser.isPending"
    >
      <form v-if="!resetResult" class="flex flex-col gap-4" @submit.prevent="submitReset">
        <p class="text-p-base text-ink-gray-7">
          {{
            __(
              'Verify {0}’s identity outside their locked account before continuing. This signs them out everywhere and removes their passkeys, authenticator and recovery codes.',
              [resetTarget?.full_name ?? ''],
            )
          }}
        </p>
        <FormControl
          v-model="resetReason"
          type="textarea"
          :label="__('Reason for reset')"
          :description="__('Recorded in the audit log.')"
          :placeholder="__('Verified on a video call after a lost phone')"
          variant="outline"
          autofocus
        />
        <ErrorMessage :message="resetError" />
      </form>

      <div v-else class="flex flex-col gap-4">
        <p class="text-p-base text-ink-gray-7">
          {{
            __(
              'Send this single-use recovery link to {0} through the channel you verified. It won’t be shown again.',
              [resetTarget?.full_name ?? ''],
            )
          }}
        </p>
        <div class="flex items-center gap-1 rounded-6 bg-surface-gray-2 py-1 pl-3 pr-1">
          <code class="min-w-0 flex-1 select-all break-all font-mono text-sm text-ink-gray-8">{{
            recoveryLink
          }}</code>
          <Button
            variant="ghost"
            icon="lucide-copy"
            :label="__('Copy recovery link')"
            @click="copyResetLink"
          />
        </div>
        <p class="text-p-sm text-ink-gray-5">
          {{ __('Expires {0}', [formatFullDate(resetResult.expires_at)]) }}
        </p>
      </div>
      <template #actions>
        <div class="flex justify-end gap-2">
          <template v-if="!resetResult">
            <Button
              :label="__('Cancel')"
              :disabled="resetUser.isPending"
              @click="resetDialogOpen = false"
            />
            <Button
              :label="__('Reset')"
              variant="solid"
              theme="red"
              :disabled="resetReason.trim().length < 5"
              :loading="resetUser.isPending"
              @click="submitReset"
            />
          </template>
          <Button v-else :label="__('Done')" variant="solid" @click="resetDialogOpen = false" />
        </div>
      </template>
    </Dialog>

    <ReauthDialog
      v-model:open="reauthOpen"
      :enrolled="!!myStatus.data?.enrolled"
      :credentials="myStatus.data?.credentials ?? []"
      :passkey-origin-supported="myStatus.data?.passkey_supported"
      @verified="onReauthVerified"
    />
  </DashboardLayout>
</template>

<script setup lang="ts">
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Dialog,
  ErrorMessage,
  FormControl,
  Select,
  SettingsRow,
  Skeleton,
  Tooltip,
} from 'frappe-ui'
import { List, ListCell, ListHeader, ListHeaderCell, ListRow, ListRows } from 'frappe-ui/list'
import { computed, ref, watch } from 'vue'

import { api, useMutation, useQuery } from '@/api'
import { DashboardLayout, DashboardRowsSkeleton } from '@/platform/dashboard'
import { Dropdown, toast } from '@/platform/feedback'
import { LoadFailed } from '@/platform/load-failed'
import { useSession } from '@/platform/session'
import { translate as __ } from '@/platform/translation'
import { TransportError } from '@/platform/transport'
import ReauthDialog from '@/shell/settings/ReauthDialog.vue'

import { policyImpact } from './policyImpact'

type PolicyOption = 'Optional' | 'Admins only' | 'Everyone'
type MemberFilter = 'all' | 'enrolled' | 'pending'

const PRESET_GRACE_DAYS = [0, 3, 7, 14, 30] as const

const session = useSession()
const overview = useQuery(api.suite.security.adminGetPolicy)
const myStatus = useQuery(api.suite.security.getStatus)
const updatePolicy = useMutation(api.suite.security.adminUpdatePolicy, { silent: true })
const resetUser = useMutation(api.suite.security.adminResetUser, { silent: true })

const selectedPolicy = ref<PolicyOption>('Optional')
const selectedGraceDays = ref('0')
const policyError = ref('')
const memberFilter = ref<MemberFilter>('all')

const resetDialogOpen = ref(false)
const resetTarget = ref<{ name: string; full_name: string } | null>(null)
const resetReason = ref('')
const resetError = ref('')
const resetResult = ref<{ recovery_token: string; expires_at: string } | null>(null)

const reauthOpen = ref(false)
const pendingAction = ref<(() => Promise<void>) | null>(null)

const policyOptions: readonly { label: string; value: PolicyOption }[] = [
  { label: __('Optional'), value: 'Optional' },
  { label: __('Admins only'), value: 'Admins only' },
  { label: __('Everyone'), value: 'Everyone' },
]

const graceOptions = computed(() => {
  const presets = PRESET_GRACE_DAYS.map((days) => ({
    label: days === 0 ? __('Immediate') : __('{0} days', [days]),
    value: String(days),
  }))
  const current = parsedGraceDays.value
  if (!PRESET_GRACE_DAYS.some((days) => days === current)) {
    presets.push({ label: __('{0} days', [current]), value: String(current) })
  }
  return presets
})

watch(
  () => overview.data,
  (data) => {
    if (!data) return
    selectedPolicy.value = data.policy
    selectedGraceDays.value = String(data.grace_days)
  },
  { immediate: true },
)

const parsedGraceDays = computed(() => {
  const num = Number.parseInt(String(selectedGraceDays.value), 10)
  return Number.isNaN(num) ? 0 : Math.max(0, num)
})

const isPolicyDirty = computed(() => {
  if (!overview.data) return false
  return (
    selectedPolicy.value !== overview.data.policy ||
    parsedGraceDays.value !== overview.data.grace_days
  )
})

const affectedSummary = computed(() => {
  const { affected, outOfTime } = policyImpact(
    overview.data?.users ?? [],
    selectedPolicy.value,
    parsedGraceDays.value,
  )
  if (outOfTime === affected) {
    return __('{0} people without a method must set one up as soon as you save', [affected])
  }
  if (outOfTime > 0) {
    return __(
      '{0} people without a method. Out of time as soon as you save: {1}. The rest have up to {2} days.',
      [affected, outOfTime, parsedGraceDays.value],
    )
  }
  return __('{0} people without a method will have up to {1} days to set one up', [
    affected,
    parsedGraceDays.value,
  ])
})

const enrolledCount = computed(
  () => overview.data?.users.filter((member) => member.state === 'enrolled').length ?? 0,
)

const pendingCount = computed(
  () =>
    overview.data?.users.filter(
      (member) =>
        member.state === 'in_grace' ||
        member.state === 'overdue' ||
        member.state === 'recovery_required',
    ).length ?? 0,
)

const filterOptions = computed<readonly { value: MemberFilter; label: string; count: number }[]>(
  () => [
    { value: 'all', label: __('All'), count: overview.data?.users.length ?? 0 },
    { value: 'enrolled', label: __('Enrolled'), count: enrolledCount.value },
    { value: 'pending', label: __('Pending'), count: pendingCount.value },
  ],
)

const filteredMembers = computed(() => {
  const users = overview.data?.users ?? []
  if (memberFilter.value === 'enrolled') {
    return users.filter((member) => member.state === 'enrolled')
  }
  if (memberFilter.value === 'pending') {
    return users.filter(
      (member) =>
        member.state === 'in_grace' ||
        member.state === 'overdue' ||
        member.state === 'recovery_required',
    )
  }
  return users
})

function discardPolicy() {
  if (!overview.data) return
  selectedPolicy.value = overview.data.policy
  selectedGraceDays.value = String(overview.data.grace_days)
  policyError.value = ''
}

function memberActions(member: { name: string; full_name: string }) {
  return [
    {
      label: __('Reset two-factor'),
      icon: 'lucide-rotate-ccw',
      theme: 'red' as const,
      onClick: () => openResetDialog(member),
    },
  ]
}

function canResetMember(user: string): boolean {
  return user !== session.user.value?.id
}

function needsReauth(error: unknown) {
  return error instanceof TransportError && error.type === 'FreshProofRequired'
}

async function savePolicy() {
  policyError.value = ''
  try {
    await updatePolicy.run({
      policy: selectedPolicy.value,
      grace_days: parsedGraceDays.value,
    })
    toast.success(__('Security policy updated'))
  } catch (error) {
    if (needsReauth(error)) {
      pendingAction.value = savePolicy
      reauthOpen.value = true
      return
    }
    policyError.value = error instanceof Error ? error.message : __('Could not save policy')
  }
}

function openResetDialog(member: { name: string; full_name: string }) {
  resetTarget.value = member
  resetReason.value = ''
  resetError.value = ''
  resetResult.value = null
  resetDialogOpen.value = true
}

async function submitReset() {
  if (!resetTarget.value || resetReason.value.trim().length < 5 || resetUser.isPending) return
  const targetName = resetTarget.value.name
  const reason = resetReason.value.trim()
  resetError.value = ''
  try {
    resetResult.value = await resetUser.run({ user: targetName, reason })
    toast.success(__('Two-factor authentication reset'))
  } catch (error) {
    if (needsReauth(error)) {
      pendingAction.value = submitReset
      reauthOpen.value = true
      return
    }
    resetError.value = error instanceof Error ? error.message : __('Could not reset account')
  }
}

async function onReauthVerified() {
  const action = pendingAction.value
  pendingAction.value = null
  if (action) await action()
}

const recoveryLink = computed(() => {
  if (!resetResult.value) return ''
  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  return `${origin}/login#recovery=${encodeURIComponent(resetResult.value.recovery_token)}`
})

async function copyResetLink() {
  if (!recoveryLink.value || typeof navigator === 'undefined' || !navigator.clipboard) return
  await navigator.clipboard.writeText(recoveryLink.value)
  toast.success(__('Recovery link copied'))
}

function stateLabel(state: string): string {
  switch (state) {
    case 'enrolled':
      return __('Enrolled')
    case 'overdue':
      return __('Due at next sign-in')
    case 'recovery_required':
      return __('Recovery required')
    default:
      return __('Optional')
  }
}

function stateTheme(state: string): 'green' | 'amber' | 'red' | 'gray' {
  switch (state) {
    case 'enrolled':
      return 'green'
    case 'overdue':
      return 'amber'
    case 'recovery_required':
      return 'red'
    default:
      return 'gray'
  }
}

function formatShortDate(value: string): string {
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return value
  return parsed.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  })
}

function formatFullDate(value: string): string {
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return value
  return parsed.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}
</script>
