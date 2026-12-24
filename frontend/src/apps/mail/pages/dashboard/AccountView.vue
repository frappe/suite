<template>
  <DashboardLayout area="admin" :breadcrumbs="BREADCRUMBS" :loading="!member.data">
    <template #loading>
      <div class="mx-auto w-full max-w-3xl space-y-8">
        <DashboardDetailHeaderSkeleton :actions="2" />
        <section v-for="section in SKELETON_SECTIONS" :key="section">
          <h2 class="mb-3 text-lg font-semibold text-ink-gray-9">{{ section }}</h2>
          <div class="space-y-3">
            <DashboardSkeletonText width="60%" />
            <DashboardSkeletonText width="45%" />
          </div>
        </section>
      </div>
    </template>
    <div v-if="data" class="mx-auto w-full max-w-3xl space-y-8">
      <DashboardDetailHeader
        :title="data.full_name || data.name"
        :badge-label="badge.label"
        :badge-theme="badge.theme"
        :meta="[data.email, data.is_admin ? __('Admin') : __('Member')]"
      >
        <template #icon>
          <Avatar
            :label="data.full_name || data.name"
            :image="data.user_image ?? undefined"
            size="3xl"
          />
        </template>
        <template #actions>
          <Button :label="__('Edit')" @click="showEdit = true" />
          <Dropdown :options="dropdownOptions" align="end">
            <Button variant="subtle" icon="lucide-ellipsis" :label="__('More')" />
          </Dropdown>
        </template>
      </DashboardDetailHeader>

      <section :aria-labelledby="`${uid}-details`">
        <h2 :id="`${uid}-details`" class="mb-3 text-lg font-semibold text-ink-gray-9">
          {{ __('Details') }}
        </h2>
        <dl class="grid grid-cols-1 gap-x-8 gap-y-3 sm:grid-cols-2">
          <div v-for="field in details" :key="field.label" class="flex min-w-0 gap-4 text-base">
            <dt class="w-28 shrink-0 text-ink-gray-5">{{ field.label }}</dt>
            <dd class="min-w-0 truncate text-ink-gray-8">{{ field.value || '—' }}</dd>
          </div>
        </dl>
      </section>

      <section :aria-labelledby="`${uid}-storage`">
        <div class="mb-3 flex items-center justify-between gap-3">
          <h2 :id="`${uid}-storage`" class="text-lg font-semibold text-ink-gray-9">
            {{ __('Storage') }}
          </h2>
          <Button
            variant="ghost"
            :label="storageUser?.cap_bytes ? __('Edit limit') : __('Set limit')"
            @click="showEditQuota = true"
          />
        </div>
        <p v-if="!storageUser" class="text-base text-ink-gray-5">{{ __('Usage unavailable') }}</p>
        <div v-else class="space-y-2.5">
          <p class="text-base tabular-nums text-ink-gray-8">
            {{ __('{0} used', [storageAmount]) }}
            <span class="text-ink-gray-5">· {{ storageLimitNote }}</span>
          </p>
          <div class="flex h-1.5 overflow-hidden rounded-full bg-surface-gray-3" aria-hidden="true">
            <div
              v-for="part in storageParts"
              :key="part.label"
              :class="part.tone"
              :style="{ width: `${part.share}%` }"
            />
          </div>
          <ul class="flex flex-wrap gap-x-4 gap-y-1 text-p-sm text-ink-gray-5">
            <li v-for="part in storageParts" :key="part.label" class="flex items-center gap-1.5">
              <span :class="part.tone" class="size-2 shrink-0 rounded-full" aria-hidden="true" />
              {{ part.text }}
            </li>
          </ul>
        </div>
      </section>

      <section :aria-labelledby="`${uid}-addresses`">
        <SectionHeading
          :id="`${uid}-addresses`"
          :title="__('Email addresses')"
          :count="data.email_addresses.length"
          @add="showAddEmail = true"
        />
        <List
          :columns="['minmax(0,1fr)', 'auto', 'auto']"
          class="-mx-3 list-row-px-3 [--_list-row-height:2.75rem]"
        >
          <ListRows v-slot="{ item: entry }" :items="data.email_addresses" row-key="email">
            <ListRow :value="entry.email">
              <ListCell>
                <span class="truncate text-base text-ink-gray-8">{{ entry.email }}</span>
                <span
                  v-if="entry.description && !entry.is_primary"
                  class="ml-3 truncate text-base text-ink-gray-5 max-sm:hidden"
                  >{{ entry.description }}</span
                >
              </ListCell>
              <ListCell>
                <Switch
                  v-if="!entry.is_primary"
                  :model-value="entry.enabled"
                  :aria-label="__('Receive mail at {0}', [entry.email])"
                  @update:model-value="(value) => toggleEmailEnabled(entry, value)"
                />
              </ListCell>
              <ListCell class="justify-end">
                <Badge v-if="entry.is_primary" :label="__('Primary')" theme="gray" />
                <Dropdown
                  v-else
                  :options="[
                    {
                      label: __('Remove'),
                      icon: 'lucide-trash-2',
                      theme: 'red',
                      onClick: () => removeEmail(entry.email),
                    },
                  ]"
                  align="end"
                >
                  <Button
                    variant="ghost"
                    icon="lucide-ellipsis"
                    :label="__('Actions for {0}', [entry.email])"
                  />
                </Dropdown>
              </ListCell>
            </ListRow>
          </ListRows>
        </List>
      </section>

      <section
        v-for="membership in memberships"
        :key="membership.key"
        :aria-labelledby="`${uid}-${membership.key}`"
      >
        <SectionHeading
          :id="`${uid}-${membership.key}`"
          :title="membership.title"
          :count="membership.items.length"
          @add="membership.add"
        />
        <p v-if="!membership.items.length" class="py-2 text-base text-ink-gray-5">
          {{ membership.empty }}
        </p>
        <List
          v-else
          :columns="['minmax(0,1fr)', '2rem']"
          class="-mx-3 list-row-px-3 [--_list-row-height:2.75rem]"
        >
          <ListRows v-slot="{ item }" :items="membership.items" row-key="id">
            <ListRow :value="item.id" :route="membership.route(item.id)">
              <ListCell>
                <span class="truncate text-base text-ink-gray-8">{{
                  item.email || item.name
                }}</span>
                <span
                  v-if="item.email && item.name"
                  class="ml-3 truncate text-base text-ink-gray-5 max-sm:hidden"
                  >{{ item.name }}</span
                >
              </ListCell>
              <ListCell class="justify-end" @click.stop.prevent>
                <Dropdown
                  :options="[
                    {
                      label: __('Remove'),
                      icon: 'lucide-trash-2',
                      theme: 'red',
                      onClick: () => membership.remove(item.id),
                    },
                  ]"
                  align="end"
                >
                  <Button
                    variant="ghost"
                    icon="lucide-ellipsis"
                    :label="__('Actions for {0}', [item.email || item.name])"
                  />
                </Dropdown>
              </ListCell>
            </ListRow>
          </ListRows>
        </List>
      </section>

      <section
        v-for="credential in CREDENTIAL_SECTIONS"
        :key="credential.kind"
        :aria-labelledby="`${uid}-${credential.kind}`"
      >
        <CredentialList :kind="credential.kind" :member-id="accountId">
          <template #heading="{ count, add }">
            <SectionHeading
              :id="`${uid}-${credential.kind}`"
              :title="credential.title"
              :count="count"
              @add="add"
            />
          </template>
        </CredentialList>
      </section>
    </div>
  </DashboardLayout>
  <Dialog v-model:open="showResetPassword" v-bind="RESET_PASSWORD_OPTIONS" />
  <Dialog v-model:open="showResetSuiteLogin" v-bind="RESET_SUITE_LOGIN_OPTIONS" />
  <Dialog v-model:open="showToggleEnabled" v-bind="TOGGLE_ENABLED_OPTIONS" />
  <Dialog v-model:open="showToggleReceiving" v-bind="TOGGLE_RECEIVING_OPTIONS" />
  <Dialog v-model:open="showDeleteMember" v-bind="DELETE_MEMBER_OPTIONS">
    <template #default>
      <p class="mb-3 text-base text-ink-gray-8">{{ accountAddress }}</p>
      <FormControl
        v-model="deletionConfirmation"
        :label="__('Type the account address')"
        :description="
          __(
            'Messages, aliases, and memberships are permanently removed. The Suite user and Drive files remain.',
          )
        "
      />
      <ErrorMessage :message="deletionError || deleteMember.error?.message" />
    </template>
  </Dialog>
  <ConvertAccountToGroupModal
    v-model="showConvertToGroup"
    :member-id="accountId"
    :address="accountAddress ?? ''"
  />
  <Dialog
    v-model:open="showTemporaryPassword"
    :title="__('One-time temporary password')"
    @update:open="
      (value) => {
        if (!value) {
          temporaryPassword = ''
          replaceTemporary.reset()
        }
      }
    "
  >
    <template #default
      ><div class="space-y-4">
        <p class="text-base text-ink-gray-6">
          {{
            __(
              'Share this password privately. It is shown once, expires after seven days, and requires a password change before Suite or Mail-client access.',
            )
          }}
        </p>
        <FormControl :value="temporaryPassword" readonly :label="__('Temporary password')" /></div
    ></template>
  </Dialog>
  <EditAccountModal
    v-if="data"
    v-model="showEdit"
    :member="data"
    @reload="member.refetch().catch(() => {})"
  />
  <EditAccountQuotaModal
    v-if="data"
    v-model="showEditQuota"
    :member="data"
    @reload="member.refetch().catch(() => {})"
  />
  <AddAccountEmailModal
    v-model="showAddEmail"
    :member-id="accountId"
    @reload="member.refetch().catch(() => {})"
  />
  <AddAccountGroupsModal
    v-model="showAddGroups"
    :member-id="accountId"
    :current-ids="currentGroupIds"
    @reload="member.refetch().catch(() => {})"
  />
  <AddAccountMailingListsModal
    v-model="showAddLists"
    :member-id="accountId"
    :current-ids="currentListIds"
    @reload="member.refetch().catch(() => {})"
  />
</template>

<script setup lang="ts">
import {
  Avatar,
  Badge,
  Button,
  Dialog,
  Dropdown,
  ErrorMessage,
  FormControl,
  Switch,
  usePageMeta,
} from 'frappe-ui'
import { List, ListCell, ListRow, ListRows } from 'frappe-ui/list'
import { computed, ref, useId, watch } from 'vue'
import { useRouter } from 'vue-router'

import { api, client, useMutation, useQuery, type InputOf } from '@/api'
import SectionHeading from '@/apps/mail/components/AccountSectionHeading.vue'
import CredentialList from '@/apps/mail/components/CredentialList.vue'
import DashboardDetailHeader from '@/apps/mail/components/DashboardDetailHeader.vue'
import DashboardDetailHeaderSkeleton from '@/apps/mail/components/DashboardDetailHeaderSkeleton.vue'
import AddAccountEmailModal from '@/apps/mail/components/Modals/AddAccountEmailModal.vue'
import AddAccountGroupsModal from '@/apps/mail/components/Modals/AddAccountGroupsModal.vue'
import AddAccountMailingListsModal from '@/apps/mail/components/Modals/AddAccountMailingListsModal.vue'
import ConvertAccountToGroupModal from '@/apps/mail/components/Modals/ConvertAccountToGroupModal.vue'
import EditAccountModal from '@/apps/mail/components/Modals/EditAccountModal.vue'
import EditAccountQuotaModal from '@/apps/mail/components/Modals/EditAccountQuotaModal.vue'
import { useAccountOptions } from '@/apps/mail/composables/useAccountOptions'
import type { QuotaUsage } from '@/apps/mail/types'
import { raiseError, raiseToast } from '@/apps/mail/utils'
import { formatDateTime } from '@/apps/mail/utils/datetime'
import { DashboardLayout, DashboardSkeletonText } from '@/platform/dashboard'
import { appPageMeta } from '@/platform/page-meta'
import { formatStorage, storageTone, storageUsed } from '@/platform/storage-format'
import { translate as __ } from '@/platform/translation'

type MemberData = {
  name: string
  email: string
  full_name: string
  user_image: string | null
  description: string
  locale: string | null
  time_zone: string | null
  last_active: string | null
  joined_on: string
  enabled: boolean
  is_admin: boolean
  disable_receiving: boolean
  email_addresses: {
    email: string
    description?: string
    is_primary: boolean
    enabled: boolean
  }[]
  groups: {
    id: string
    name: string
    email: string
  }[]
  mailing_lists: {
    id: string
    name: string
    email: string
  }[]
  quota: QuotaUsage
}
const { accountId } = defineProps<{
  accountId: string
}>()
const router = useRouter()
const { localeLabel } = useAccountOptions()
const showDeleteMember = ref(false)
const showConvertToGroup = ref(false)
const deletionConfirmation = ref('')
const showResetPassword = ref(false)
const showTemporaryPassword = ref(false)
const temporaryPassword = ref('')
const replaceTemporary = useMutation(api.suite.users.replaceTemporaryPassword)
async function replaceTemporaryPassword() {
  const result = await replaceTemporary.run({ user: accountId })
  temporaryPassword.value = result.temporary_password
  showTemporaryPassword.value = true
}
const showToggleEnabled = ref(false)
const showToggleReceiving = ref(false)
const showEdit = ref(false)
const showEditQuota = ref(false)
const showAddEmail = ref(false)
const showAddGroups = ref(false)
const showAddLists = ref(false)
const member = useQuery(api.mail.admin.members.get, () => ({
  member_id: accountId,
}))
watch(
  () => member.error,
  (error) => {
    if (!error || showConvertToGroup.value) return
    raiseError(error)
    router.replace({
      name: 'mail-accounts',
    })
  },
)
// SAFETY: suite/mail/api/admin.py::get_member owns this response projection; undefined represents a pending query.
const data = computed(() => member.data as MemberData | undefined)
usePageMeta(() => appPageMeta(data.value?.email, 'Mail'))
const accountAddress = computed(
  () => data.value?.email_addresses.find((entry) => entry.is_primary)?.email || data.value?.email,
)
const storage = useQuery(api.suite.storage.get)
const storageUser = computed(() => storage.data?.users.find((user) => user.name === accountId))
const uid = useId()
const SKELETON_SECTIONS = [__('Details'), __('Storage'), __('Email addresses')]
const CREDENTIAL_SECTIONS = [
  { kind: 'app_password', title: __('App passwords') },
  { kind: 'api_key', title: __('API keys') },
] as const
const details = computed(() => {
  const member = data.value
  if (!member) return []
  return [
    { label: __('Role'), value: member.is_admin ? __('Admin') : __('Member') },
    { label: __('Receiving'), value: member.disable_receiving ? __('Off') : __('On') },
    { label: __('Language'), value: localeLabel(member.locale) },
    { label: __('Time zone'), value: member.time_zone ?? '' },
    { label: __('Last active'), value: lastActive.value },
    { label: __('Added'), value: joinedOn.value },
  ]
})
const storageAmount = computed(() =>
  storageUser.value ? formatStorage(storageUsed(storageUser.value)) : '',
)
const storageLimitNote = computed(() => {
  const cap = storageUser.value?.cap_bytes
  return cap ? __('of {0}', [formatStorage(cap)]) : __('No limit')
})
const storageParts = computed(() => {
  const user = storageUser.value
  if (!user) return []
  const scale = Math.max(user.cap_bytes ?? 0, storageUsed(user), 1)
  return [
    {
      label: 'drive',
      tone: storageTone.drive,
      share: (user.drive_bytes / scale) * 100,
      text: __('Drive {0}', [formatStorage(user.drive_bytes)]),
    },
    {
      label: 'mail',
      tone: storageTone.mail,
      share: ((user.mail_bytes ?? 0) / scale) * 100,
      text:
        user.mail_bytes === null
          ? __('Mail unavailable')
          : __('Mail {0}', [formatStorage(user.mail_bytes)]),
    },
  ]
})
const memberships = computed(() => [
  {
    key: 'groups',
    title: __('Groups'),
    empty: __('Not a member of any group.'),
    items: data.value?.groups ?? [],
    add: () => (showAddGroups.value = true),
    remove: removeGroup,
    route: (groupId: string) => ({ name: 'mail-group', params: { groupId } }),
  },
  {
    key: 'lists',
    title: __('Mailing lists'),
    empty: __('Not a recipient of any mailing list.'),
    items: data.value?.mailing_lists ?? [],
    add: () => (showAddLists.value = true),
    remove: removeList,
    route: (listId: string) => ({ name: 'mail-mailing-list', params: { listId } }),
  },
])
const currentGroupIds = computed(() => data.value?.groups.map((g) => g.id) || [])
const currentListIds = computed(() => data.value?.mailing_lists.map((l) => l.id) || [])
const toggleEmailEnabled = async (
  entry: {
    email: string
    enabled: boolean
  },
  value: boolean,
) => {
  await client.mutation(api.mail.admin.members.setEmailEnabled, {
    member_id: accountId,
    email: entry.email,
    enabled: value ? 1 : 0,
  })
  raiseToast(value ? __('Email address enabled') : __('Email address disabled'))
}
const removeEmail = async (email: string) => {
  await client.mutation(api.mail.admin.members.removeEmail, {
    member_id: accountId,
    email,
  })
  member.refetch().catch(() => {})
  raiseToast(__('Email address removed'))
}
const removeGroup = async (groupId: string) => {
  await client.mutation(api.mail.admin.groups.removeMemberFromGroup, {
    member_id: accountId,
    group_id: groupId,
  })
  member.refetch().catch(() => {})
  raiseToast(__('Removed from group'))
}
const removeList = async (listId: string) => {
  await client.mutation(api.mail.admin.mailingLists.removeMemberFromMailingList, {
    member_id: accountId,
    list_id: listId,
  })
  member.refetch().catch(() => {})
  raiseToast(__('Removed from mailing list'))
}
const badge = computed<{
  label: string
  theme: 'green' | 'gray'
}>(() =>
  data.value?.enabled
    ? {
        label: __('Active'),
        theme: 'green',
      }
    : {
        label: __('Disabled'),
        theme: 'gray',
      },
)
const formatDate = (value?: string | null) => formatDateTime(value)
const lastActive = computed(() => formatDate(data.value?.last_active) || __('Never'))
const joinedOn = computed(() => formatDate(data.value?.joined_on))
const BREADCRUMBS = computed(() => [
  {
    label: __('Users'),
    route: '/admin/users',
  },
  {
    label: data.value?.full_name || data.value?.email || '',
  },
])

async function setEnabled(enabled: boolean) {
  await client.mutation(api.suite.users.update, {
    user: accountId,
    enabled,
  })
  showToggleEnabled.value = false
  raiseToast(enabled ? __('Account enabled') : __('Account disabled'))
}
const TOGGLE_ENABLED_OPTIONS = computed(() => {
  const enabling = !data.value?.enabled
  return {
    title: enabling ? __('Enable account') : __('Disable account'),
    message: enabling
      ? __('Are you sure you want to enable this account? They will be able to log in again.')
      : __('Are you sure you want to disable this account? They will no longer be able to log in.'),
    actions: [
      {
        label: __('Confirm'),
        variant: 'solid' as const,
        onClick: () => setEnabled(enabling),
      },
    ],
  }
})
async function setReceiving(enabled: boolean) {
  await client.mutation(api.mail.admin.members.setReceivingEnabled, {
    member_id: accountId,
    enabled,
  })
  showToggleReceiving.value = false
  raiseToast(enabled ? __('Receiving enabled') : __('Receiving disabled'))
}
const TOGGLE_RECEIVING_OPTIONS = computed(() => {
  const enabling = Boolean(data.value?.disable_receiving)
  return {
    title: enabling ? __('Enable receiving') : __('Disable receiving'),
    message: enabling
      ? __(
          'Are you sure you want to enable receiving for this account? Mail addressed to it will be delivered again.',
        )
      : __(
          'Are you sure you want to disable receiving for this account? It can still send emails, but mail addressed to it will bounce back to the sender.',
        ),
    actions: [
      {
        label: __('Confirm'),
        variant: 'solid' as const,
        onClick: () => setReceiving(enabling),
      },
    ],
  }
})
const resetPassword = useMutation(api.mail.public.sendResetLink)
async function resetPasswordSubmit() {
  const input: InputOf<typeof api.mail.public.sendResetLink> = {
    user: accountAddress.value ?? accountId,
  }
  await resetPassword.run(input)
  showResetPassword.value = false
  raiseToast(__('Reset password link sent.'))
}
const RESET_PASSWORD_OPTIONS = {
  title: __('Reset password'),
  message: __(
    'Send a password reset link to this account? The link will be emailed to their backup email address.',
  ),
  actions: [
    {
      label: __('Confirm'),
      variant: 'solid' as const,
      onClick: () => resetPasswordSubmit(),
    },
  ],
}
const showResetSuiteLogin = ref(false)
const resetSuiteLogin = useMutation(api.mail.admin.credentials.renewSuiteLogin)
async function resetSuiteLoginSubmit() {
  await resetSuiteLogin.run({ member_id: accountId })
  showResetSuiteLogin.value = false
  raiseToast(__('Suite app password reset.'))
}
const RESET_SUITE_LOGIN_OPTIONS = computed(() => ({
  title: __('Reset Suite app password'),
  message: __(
    'Give Suite a new app password for this account? The one it uses now stops working. Use this when Suite can no longer reach this mailbox.',
  ),
  actions: [
    {
      label: __('Reset'),
      variant: 'solid' as const,
      loading: resetSuiteLogin.isPending,
      onClick: () => resetSuiteLoginSubmit(),
    },
  ],
}))
const deletionError = ref('')
const deleteMember = useMutation(api.suite.users.deleteMail)
async function deleteMemberSubmit() {
  const input: InputOf<typeof api.suite.users.deleteMail> = {
    user: accountId,
    confirmation: deletionConfirmation.value,
  }
  const result = await deleteMember.run(input)
  if (!result.success) {
    deletionError.value = result.error || __('Deletion failed. Retry before reusing the address.')
    return
  }
  showDeleteMember.value = false
  raiseToast(__('Mail account deleted. Suite user and Drive files were preserved.'))
  router.push('/admin/users')
}
const DELETE_MEMBER_OPTIONS = computed(() => ({
  title: __('Delete Mail account'),
  message: __(
    'Mail account deletion is permanent. Future messages may reach a new holder of the address.',
  ),
  size: 'xl' as const,
  icon: 'lucide-alert-triangle',
  theme: 'amber' as const,
  actions: [
    {
      label: __('Confirm'),
      variant: 'solid' as const,
      theme: 'red' as const,
      disabled: !!data.value?.enabled || deletionConfirmation.value !== accountAddress.value,
      loading: deleteMember.isPending,
      onClick: () => deleteMemberSubmit(),
    },
  ],
}))
const dropdownOptions = computed(() => [
  {
    group: '',
    options: [
      ...(data.value?.enabled
        ? [
            {
              label: __('Reset password'),
              icon: 'lucide-mail',
              onClick: () => (showResetPassword.value = true),
            },
          ]
        : []),
      {
        label: __('Replace temporary password'),
        icon: 'lucide-key',
        onClick: replaceTemporaryPassword,
      },
      ...(data.value?.enabled
        ? [
            {
              label: __('Reset Suite app password'),
              icon: 'lucide-key-round',
              onClick: () => (showResetSuiteLogin.value = true),
            },
          ]
        : []),
    ],
  },
  {
    group: '',
    options: [
      data.value?.disable_receiving
        ? {
            label: __('Enable receiving'),
            icon: 'lucide-mail-check',
            onClick: () => (showToggleReceiving.value = true),
          }
        : {
            label: __('Disable receiving'),
            icon: 'lucide-mail-x',
            onClick: () => (showToggleReceiving.value = true),
          },
      data.value?.enabled
        ? {
            label: __('Disable'),
            icon: 'lucide-user-x',
            onClick: () => (showToggleEnabled.value = true),
          }
        : {
            label: __('Enable'),
            icon: 'lucide-user-check',
            onClick: () => (showToggleEnabled.value = true),
          },
      {
        label: __('Transfer Drive'),
        icon: 'lucide-folder-output',
        condition: () => !data.value?.enabled,
        route: `/admin/users?action=transfer&user=${encodeURIComponent(accountId)}`,
      },
      {
        label: __('Convert to group'),
        icon: 'lucide-users',
        disabled: !!data.value?.enabled,
        onClick: () => (showConvertToGroup.value = true),
      },
      {
        label: __('Delete Mail account'),
        icon: 'lucide-trash-2',
        disabled: !!data.value?.enabled,
        onClick: () => {
          deletionConfirmation.value = ''
          deletionError.value = ''
          deleteMember.reset()
          showDeleteMember.value = true
        },
      },
    ],
  },
])
</script>
