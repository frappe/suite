<template>
  <ProfileSettings>
    <FrappeAccountRow v-if="session.capabilities.value.frappeAccount" />

    <div ref="sessionsSection" class="pt-2">
      <SettingsSection :title="__('Active sessions')">
        <template v-if="hasOtherSessions" #actions>
          <Button
            variant="subtle"
            :label="__('Sign out others')"
            :aria-label="__('Sign out other sessions')"
            :disabled="revokingOthers || revokingSid !== null"
            :loading="revokingOthers"
            @click="signOutOtherSessions"
          />
        </template>
        <p class="mt-1 text-p-base text-ink-gray-6">
          {{ __('Devices currently signed in to your account.') }}
        </p>
        <p
          v-if="sessions.status === 'pending' || (!sessions.data && sessions.isFetching)"
          class="mt-3 text-p-sm text-ink-gray-5"
        >
          {{ __('Loading active sessions…') }}
        </p>
        <div
          v-else-if="sessions.error && !sessions.data"
          class="mt-3 flex items-center gap-2 text-p-sm text-ink-red-3"
        >
          <span>{{ __('Could not load active sessions.') }}</span>
          <Button variant="ghost" size="sm" :label="__('Try again')" @click="sessions.refetch()" />
        </div>
        <div v-else-if="sessions.data?.length" class="mt-3">
          <div
            v-for="item in sessions.data"
            :key="item.sid"
            class="-mx-2 flex items-center gap-3 rounded-4 px-3 max-sm:-mx-4 max-sm:px-4"
          >
            <span class="flex min-w-0 flex-1 items-center gap-3 py-2 max-sm:py-3">
              <span
                :class="[deviceIcon(item.device_type), 'size-4 shrink-0 text-ink-gray-6']"
                aria-hidden="true"
              />
              <span class="flex min-w-0 flex-1 flex-col">
                <span class="flex min-w-0 items-center gap-2">
                  <span class="truncate text-base text-ink-gray-8">{{ item.device }}</span>
                  <Badge
                    v-if="item.is_current"
                    :label="__('This device')"
                    size="sm"
                    class="shrink-0"
                  />
                </span>
                <span class="truncate text-p-sm text-ink-gray-5">
                  {{ sessionSubtitle(item) }}
                </span>
              </span>
            </span>
            <Button
              v-if="!item.is_current"
              variant="ghost"
              :label="__('Sign out')"
              :aria-label="
                __('Sign out {0} ({1})', [item.device, formatDateTime(item.last_active)])
              "
              :disabled="revokingOthers || revokingSid !== null"
              :loading="revokingSid === item.sid"
              @click="signOutSession(item.sid)"
            />
          </div>
        </div>
      </SettingsSection>
    </div>
  </ProfileSettings>
</template>

<script setup lang="ts">
import { Badge, Button } from 'frappe-ui'
import { computed, ref, useTemplateRef, watch } from 'vue'

import { api, useMutation, useQuery } from '@/api'
import FrappeAccountRow from '@/composition/FrappeAccountRow.vue'
import { confirm, toast } from '@/platform/feedback'
import { useSession } from '@/platform/session'
import { onSettingsSectionAsked } from '@/platform/settings'
import SettingsSection from '@/platform/settings/SettingsSection.vue'
import { translate as __ } from '@/platform/translation'
import ProfileSettings from '@/shell/settings/ProfileSettings.vue'

const session = useSession()
const sessions = useQuery(api.suite.account.listSessions)
const revokeSessions = useMutation(api.suite.account.revokeSessions)

const revokingSid = ref<string | null>(null)
const revokingOthers = ref(false)
const confirmingOthers = ref(false)

const hasOtherSessions = computed(() => sessions.data?.some((item) => !item.is_current) ?? false)

const sessionsSection = useTemplateRef<HTMLElement>('sessionsSection')
const pendingScroll = ref(false)
onSettingsSectionAsked(
  () => 'account.profile.sessions',
  () => {
    pendingScroll.value = true
  },
)
watch(
  [pendingScroll, sessionsSection],
  ([requested, el]) => {
    if (!requested || !el) return
    pendingScroll.value = false
    el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  },
  { flush: 'post' },
)

async function signOutSession(sid: string) {
  if (revokingSid.value !== null || revokingOthers.value) return
  revokingSid.value = sid
  try {
    await revokeSessions.run({ session_id: sid })
    toast.success(__('Session signed out'))
  } catch {
    return
  } finally {
    revokingSid.value = null
  }
}

async function signOutOtherSessions() {
  if (revokingSid.value !== null || revokingOthers.value || confirmingOthers.value) return
  confirmingOthers.value = true
  const confirmed = await confirm({
    title: __('Sign out other sessions'),
    message: __('All other devices signed in to your account will be signed out.'),
    confirmLabel: __('Sign out others'),
    destructive: true,
  }).finally(() => {
    confirmingOthers.value = false
  })
  if (!confirmed) return
  revokingOthers.value = true
  try {
    await revokeSessions.run({})
    toast.success(__('Other sessions signed out'))
  } catch {
    return
  } finally {
    revokingOthers.value = false
  }
}

function deviceIcon(type: 'desktop' | 'mobile' | 'tablet' | 'unknown'): string {
  if (type === 'desktop') return 'lucide-monitor'
  if (type === 'mobile') return 'lucide-smartphone'
  if (type === 'tablet') return 'lucide-tablet'
  return 'lucide-monitor-smartphone'
}

function sessionSubtitle(item: { ip_address: string | null; last_active: string }): string {
  const active = formatDateTime(item.last_active)
  return item.ip_address
    ? __('{0} · Last active {1}', [item.ip_address, active])
    : __('Last active {0}', [active])
}

function formatDateTime(value: string): string {
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return value
  return parsed.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}
</script>
