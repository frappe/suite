<template>
  <div class="relative flex h-full min-h-0 flex-col">
    <PhoneTitleHeader :title="__('Settings')" class="shrink-0" />

    <div
      class="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3"
    >
      <button
        class="active:bg-surface-gray-1 flex w-full items-center gap-3.5 rounded-6 px-1 py-3.5"
        @click="openSettingsPage('account.profile')"
      >
        <Avatar :label="fullName" :image="avatar ?? undefined" size="2xl" class="size-14" />
        <div class="min-w-0 flex-1 text-left">
          <div class="text-ink-gray-9 truncate text-md !font-semibold">{{ fullName }}</div>
          <div class="text-ink-gray-5 mt-0.5 truncate text-sm">{{ loginId }}</div>
        </div>
        <span class="lucide-chevron-right text-ink-gray-4 size-4 shrink-0" aria-hidden="true" />
      </button>

      <MobileSettingsCard v-if="accounts.length > 1">
        <MobileSettingsRow
          icon="lucide-arrow-left-right"
          :label="__('Switch account')"
          @click="pickingAccount = true"
        >
          <template #trailing>
            <span class="text-ink-gray-5 min-w-0 max-w-[50%] shrink truncate">
              {{ allAccounts?.active ? __('All accounts') : (current?._name ?? '') }}
            </span>
          </template>
        </MobileSettingsRow>
      </MobileSettingsCard>

      <BottomSheet v-model:open="pickingAccount" :title="__('Accounts')">
        <div class="px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          <MobileSettingsRow
            v-for="account in orderedAccounts"
            :key="account.id"
            class="rounded-6"
            :label="account._name ?? ''"
            :chevron="false"
            @click="pick(() => emit('switchAccount', account.id))"
          >
            <template #leading>
              <Avatar :label="account._name ?? ''" size="md" />
            </template>
            <template #trailing>
              <span
                v-if="!allAccounts?.active && account.id === accountId"
                class="lucide-check text-ink-gray-6 size-4 shrink-0"
                aria-hidden="true"
              />
              <span v-else-if="unread?.[account.id]" class="text-ink-gray-5 shrink-0 tabular-nums">
                {{ accountUnreadLabel(unread[account.id]!) }}
                <span class="sr-only">{{ __('unread') }}</span>
              </span>
            </template>
          </MobileSettingsRow>
          <MobileSettingsRow
            v-if="allAccounts"
            class="rounded-6"
            :label="__('All accounts')"
            :chevron="false"
            @click="pick(() => emit('switchToAll'))"
          >
            <template #leading>
              <span :class="ALL_ACCOUNTS_ICON">
                <span class="lucide-users size-3.5" aria-hidden="true" />
              </span>
            </template>
            <template #trailing>
              <span
                v-if="allAccounts.active"
                class="lucide-check text-ink-gray-6 size-4 shrink-0"
                aria-hidden="true"
              />
              <span v-else-if="allAccounts.unread" class="text-ink-gray-5 shrink-0 tabular-nums">
                {{ accountUnreadLabel(allAccounts.unread) }}
                <span class="sr-only">{{ __('unread') }}</span>
              </span>
            </template>
          </MobileSettingsRow>
        </div>
      </BottomSheet>

      <SettingsList
        :groups="ownGroups"
        :exclude="excluded"
        flat
        @open="(tab) => openSettingsPage(tab.id as SettingsTabId)"
      />

      <MobileSettingsCard v-if="push.available.value && !notificationsPage">
        <MobileSettingsRow
          icon="lucide-bell"
          :label="__('Notifications')"
          :chevron="false"
          @click="push.toggle"
        >
          <template #trailing>
            <Switch
              :model-value="push.enabled.value"
              :disabled="push.switching.value"
              @click.stop
              @update:model-value="push.toggle"
            />
          </template>
        </MobileSettingsRow>
      </MobileSettingsCard>

      <slot name="account" />

      <MobileSettingsCard>
        <MobileSettingsRow
          icon="lucide-log-out"
          :label="__('Log out')"
          theme="red"
          :chevron="false"
          @click="showLogoutConfirm = true"
        />
      </MobileSettingsCard>
    </div>

    <AdaptiveDialog
      v-model:open="showLogoutConfirm"
      v-bind="{
        title: __('Log out of your account?'),
        icon: 'lucide-alert-triangle',
        theme: 'amber',
        actions: [{ label: __('Log out'), theme: 'red', onClick: logout.submit }],
      }"
    />
  </div>
</template>

<script setup lang="ts">
import { Avatar, BottomSheet, Switch } from 'frappe-ui'
import { computed, inject, onMounted, ref } from 'vue'

import MobileSettingsCard from '@/apps/mail/components/mobile/MobileSettingsCard.vue'
import MobileSettingsRow from '@/apps/mail/components/mobile/MobileSettingsRow.vue'
import { accountUnreadLabel, type AccountUnread } from '@/platform/area-sidebar'
import AdaptiveDialog from '@/platform/feedback/AdaptiveDialog.vue'
import PhoneTitleHeader from '@/platform/phone-chrome/PhoneTitleHeader.vue'
import { useDevicePushSwitch, type PushApp } from '@/platform/pwa'
import { useSession } from '@/platform/session'
import { translate as __ } from '@/platform/translation'
import type { SettingsTabId } from '@/shell/settings/settings'
import SettingsList from '@/shell/settings/SettingsList.vue'
import { openSettingsPage, useSettingsGroups } from '@/shell/settings/useSettingsDialog'

const props = defineProps<{
  accounts: { id: string; _name: string | null; is_personal?: boolean }[]
  accountId?: string
  allAccounts?: { active: boolean; unread?: number }
  unread?: AccountUnread
  logout: { submit: () => void }
  app?: PushApp
  notificationsPage?: boolean
}>()

const emit = defineEmits<{ switchAccount: [accountId: string]; switchToAll: [] }>()

const current = computed(() => props.accounts.find((account) => account.id === props.accountId))
const ALL_ACCOUNTS_ICON =
  'bg-surface-gray-2 text-ink-gray-6 flex size-6 shrink-0 items-center justify-center rounded-full'
const pickingAccount = ref(false)
const pick = (choose: () => void) => {
  pickingAccount.value = false
  choose()
}

const orderedAccounts = computed(() =>
  [...props.accounts].sort((a, b) => Number(!!b.is_personal) - Number(!!a.is_personal)),
)

const excluded = computed(() =>
  props.app ? ['account.profile', 'account.storage'] : ['account.profile'],
)

const ownGroups = computed(() => {
  const groups = settings.groups.value
  if (!props.app) return groups
  const kept = ['account', 'workspace', props.app]
  return groups.filter((group) => kept.includes(group.tabs[0]?.id.split('.')[0] ?? ''))
})

interface ProfileUser {
  data?: { user_image?: string | null; full_name?: string; name?: string; email?: string } | null
}
const user = inject<ProfileUser>('$user')

const settings = useSettingsGroups()
onMounted(() => void settings.refresh())

const showLogoutConfirm = ref(false)

const push = useDevicePushSwitch(props.app)

const session = useSession()
const fullName = computed(() => session.user.value?.fullName ?? user?.data?.full_name ?? '')
const avatar = computed(() => session.user.value?.avatar ?? user?.data?.user_image ?? null)
const loginId = computed(() => user?.data?.name ?? '')
</script>
