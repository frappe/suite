<template>
  <Dialog
    v-model:open="show"
    v-bind="{
      title: __('Edit account'),
      actions: [
        {
          label: __('Save'),
          variant: 'solid' as const,
          disabled: !description,
          loading: updateMember.isPending,
          onClick: updateMemberSubmit,
        },
      ],
    }"
  >
    <template #default>
      <div class="space-y-4">
        <FormControl v-model="role" type="select" :label="__('Role')" :options="ROLE_OPTIONS" />
        <FormControl v-model="description" :label="__('Full name')" />
        <div class="space-y-1.5">
          <label class="text-ink-gray-5 block text-xs">{{ __('Locale') }}</label>
          <Combobox
            :model-value="locale"
            :options="localeOptions"
            :placeholder="__('Select a locale')"
            @update:model-value="locale = typeof $event === 'string' ? $event : null"
          />
        </div>
        <div class="space-y-1.5">
          <label class="text-ink-gray-5 block text-xs">{{ __('Time zone') }}</label>
          <Combobox
            :model-value="timeZone"
            :options="timeZoneOptions"
            :placeholder="__('Select a time zone')"
            @update:model-value="timeZone = typeof $event === 'string' ? $event : null"
          />
        </div>
        <ErrorMessage
          :message="
            updateMember.error ? updateMember.error.message || __('Request failed.') : undefined
          "
        />
      </div>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { Combobox, Dialog, ErrorMessage, FormControl } from 'frappe-ui'
import { ref, watch } from 'vue'

import { api, useMutation, type InputOf } from '@/api'
import { useAccountOptions } from '@/apps/mail/composables/useAccountOptions'
import { raiseToast } from '@/apps/mail/utils'
import { translate as __ } from '@/platform/translation'

type MemberData = {
  name: string
  is_admin: boolean
  description?: string
  locale?: string | null
  time_zone?: string | null
}
const show = defineModel<boolean>({ required: true })
const { member } = defineProps<{
  member: MemberData
}>()
const emit = defineEmits(['reload'])
const ROLE_OPTIONS = [
  {
    label: __('Member'),
    value: 'user',
  },
  {
    label: __('Admin'),
    value: 'admin',
  },
]
const role = ref('user')
const description = ref('')
const locale = ref<string | null>(null)
const timeZone = ref<string | null>(null)
const { localeOptions, timeZoneOptions } = useAccountOptions()
watch(show, () => {
  if (show.value && member) {
    role.value = member.is_admin ? 'admin' : 'user'
    description.value = member.description || ''
    locale.value = member.locale || null
    timeZone.value = member.time_zone || ''
    updateMember.reset()
  }
})
const updateMember = useMutation(api.mail.admin.members.update)
async function updateMemberSubmit() {
  const input: InputOf<typeof api.mail.admin.members.update> = {
    member_id: member.name,
    role: role.value,
    description: description.value?.trim(),
    locale: locale.value || '',
    time_zone: timeZone.value || '',
  }
  await updateMember.run(input)
  show.value = false
  emit('reload')
  raiseToast(__('Account updated'))
}
</script>
