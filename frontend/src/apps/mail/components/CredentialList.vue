<template>
  <slot name="heading" :count="list.data?.length" :add="() => (creating = true)" />
  <LoadFailed
    v-if="list.status === 'error'"
    variant="section"
    class="py-2"
    :title="loadError ?? ''"
    :retry="() => list.refetch()"
  />
  <List
    v-if="credentials.length"
    :columns="['minmax(0,1fr)', 'auto']"
    class="-mx-3 list-row-px-3 [--_list-row-height:2.75rem]"
  >
    <ListRows v-slot="{ item }" :items="credentials" row-key="id">
      <ListRow :value="item.id">
        <ListCell>
          <span class="truncate text-base text-ink-gray-8">{{ item.description }}</span>
          <span class="ml-3 truncate text-base text-ink-gray-5 max-sm:hidden">
            {{ lifetime(item) }}
          </span>
        </ListCell>
        <ListCell class="justify-end">
          <span v-if="item.is_suite_login" class="text-base text-ink-gray-5">
            {{ __('Used by Suite') }}
          </span>
          <Dropdown
            v-else
            :options="[
              {
                label: __('Revoke'),
                icon: 'lucide-trash-2',
                theme: 'red',
                onClick: () => revoke(item),
              },
            ]"
            align="end"
          >
            <Button
              variant="ghost"
              icon="lucide-ellipsis"
              :label="__('Actions for {0}', [item.description])"
            />
          </Dropdown>
        </ListCell>
      </ListRow>
    </ListRows>
  </List>
  <div
    v-else-if="list.status === 'pending'"
    role="status"
    :aria-label="__('Loading')"
    class="flex h-11 items-center"
  >
    <Skeleton class="h-3 w-48 rounded-4" />
  </div>
  <p v-else-if="list.status === 'success'" class="py-2 text-base text-ink-gray-5">
    {{ copy.empty }}
  </p>

  <Dialog
    v-model:open="creating"
    v-bind="{
      title: copy.create,
      actions: [
        {
          label: __('Create'),
          variant: 'solid' as const,
          disabled: !name.trim(),
          loading: createOwn.isPending || createForMember.isPending,
          onClick: create,
        },
      ],
    }"
  >
    <template #default>
      <div class="space-y-4">
        <FormControl
          v-model="name"
          variant="outline"
          :label="__('Name')"
          :placeholder="copy.placeholder"
          :description="__('So you can tell it apart from the others later.')"
        />
        <FormControl
          v-model="lifespan"
          type="select"
          variant="outline"
          :label="__('Expires')"
          :options="LIFESPANS"
        />
        <ErrorMessage :message="createError" />
      </div>
    </template>
  </Dialog>

  <Dialog
    :open="!!secret"
    :title="copy.created"
    @update:open="(open: boolean) => !open && (secret = '')"
  >
    <template #default>
      <div class="space-y-4">
        <p class="text-base text-ink-gray-6">{{ copy.shareOnce }}</p>
        <div class="flex items-end gap-2">
          <FormControl class="flex-1" :value="secret" readonly :label="copy.noun" />
          <Button :label="__('Copy')" icon-left="lucide-copy" @click="copyToClipBoard(secret)" />
        </div>
      </div>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { Button, Dialog, ErrorMessage, FormControl, Skeleton } from 'frappe-ui'
import { List, ListCell, ListRow, ListRows } from 'frappe-ui/list'
import { computed, ref, watch } from 'vue'

import { api, client, useMutation, useQuery } from '@/api'
import { copyToClipBoard, raiseToast } from '@/apps/mail/utils'
import { formatDateTime } from '@/apps/mail/utils/datetime'
import { confirm, Dropdown, failureLine } from '@/platform/feedback'
import { LoadFailed } from '@/platform/load-failed'
import { translate as __ } from '@/platform/translation'

type Kind = 'app_password' | 'api_key'
interface Credential {
  id: string
  description: string
  created_at: string | null
  expires_at: string | null
  is_suite_login: boolean
}

const { kind, memberId } = defineProps<{ kind: Kind; memberId?: string }>()
defineSlots<{ heading?: (scope: { count?: number; add: () => void }) => unknown }>()
const creating = ref(false)

const DAY = 24 * 60 * 60 * 1000
const LIFESPANS = [
  { label: __('Never'), value: '' },
  { label: __('In 30 days'), value: '30' },
  { label: __('In 90 days'), value: '90' },
  { label: __('In a year'), value: '365' },
]

const copy = computed(() => {
  const forMember = !!memberId
  if (kind === 'app_password')
    return {
      noun: __('App password'),
      empty: __('No app passwords yet.'),
      create: __('New app password'),
      created: __('App password created'),
      placeholder: __('Thunderbird on my laptop'),
      revoked: __('App password revoked'),
      shareOnce: forMember
        ? __(
            'Share it privately with the account holder. They sign in to mail apps with it in place of their password. It is shown only once.',
          )
        : __(
            'Use it in place of your password when a mail app asks for one. Copy it now: it is shown only once.',
          ),
    }
  return {
    noun: __('API key'),
    empty: __('No API keys yet.'),
    create: __('New API key'),
    created: __('API key created'),
    placeholder: __('Backup script'),
    revoked: __('API key revoked'),
    shareOnce: forMember
      ? __('Share it privately with the account holder. It is shown only once.')
      : __('Copy it now: it is shown only once.'),
  }
})

const own = useQuery(api.mail.credentials.list, () => (memberId ? false : { kind }))
const member = useQuery(api.mail.admin.credentials.list, () =>
  memberId ? { member_id: memberId, kind } : false,
)
const list = computed(() => (memberId ? member : own))
const credentials = computed<Credential[]>(() => list.value.data ?? [])
const loadError = computed<string | undefined>(
  (shownDuringRetry) => failureLine(list.value.error) ?? shownDuringRetry,
)

function lifetime(credential: Credential) {
  const created = __('Created {0}', [formatDateTime(credential.created_at, 'MMM D YYYY')])
  const expires = credential.expires_at
    ? __('expires {0}', [formatDateTime(credential.expires_at, 'MMM D YYYY')])
    : __('no expiry')
  return `${created} · ${expires}`
}

const name = ref('')
const lifespan = ref('')
const secret = ref('')
const createOwn = useMutation(api.mail.credentials.create, { silent: true })
const createForMember = useMutation(api.mail.admin.credentials.create, { silent: true })
const createError = computed(() => failureLine(createOwn.error ?? createForMember.error))
watch(creating, (open) => {
  if (!open) return
  name.value = ''
  lifespan.value = ''
  createOwn.reset()
  createForMember.reset()
})

async function create() {
  const days = Number(lifespan.value)
  const input = {
    kind,
    description: name.value.trim(),
    expires_at: days ? new Date(Date.now() + days * DAY).toISOString() : null,
  }
  const created = memberId
    ? await createForMember.run({ ...input, member_id: memberId })
    : await createOwn.run(input)
  creating.value = false
  secret.value = created.secret
}

async function revoke(credential: Credential) {
  const confirmed = await confirm({
    title: __('Revoke “{0}”?', [credential.description]),
    message: __('Apps that sign in with it lose access to mail right away.'),
    confirmLabel: __('Revoke'),
    destructive: true,
  })
  if (!confirmed) return
  if (memberId)
    await client.mutation(api.mail.admin.credentials.revoke, {
      member_id: memberId,
      kind,
      id: credential.id,
    })
  else await client.mutation(api.mail.credentials.revoke, { kind, id: credential.id })
  raiseToast(copy.value.revoked)
}
</script>
