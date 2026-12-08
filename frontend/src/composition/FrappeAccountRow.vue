<template>
  <SettingsRow :title="__('Frappe account')" :description>
    <Button
      v-if="connectedAs"
      :label="__('Disconnect')"
      :loading="disconnect.isPending"
      :size="buttonSize"
      @click="disconnect.run({})"
    />
    <Button
      v-else
      :label="__('Connect')"
      :loading="connect.isPending"
      :disabled="!account.data"
      :size="buttonSize"
      @click="onConnect"
    />
  </SettingsRow>
</template>

<script setup lang="ts">
import { Button, SettingsRow } from 'frappe-ui'
import { computed } from 'vue'

import { api, useMutation, useQuery } from '@/api'
import { useScreenSize } from '@/platform/phone-width'
import { translate as __ } from '@/platform/translation'

const account = useQuery(api.suite.frappeAccount.get)
const connect = useMutation(api.suite.frappeAccount.connect)
const disconnect = useMutation(api.suite.frappeAccount.disconnect)
const { isMobile } = useScreenSize()
const buttonSize = computed(() => (isMobile.value ? 'md' : 'sm'))

const connectedAs = computed(() => account.data?.site_user ?? null)
const site = computed(() => {
  const url = account.data?.site_url
  return url ? new URL(url).host : ''
})
const description = computed(() =>
  connectedAs.value
    ? __('Connected as {0}. Your holidays and leave show in Calendar.', [connectedAs.value])
    : __('Connect your account on {0} to see your holidays and leave in Calendar.', [site.value]),
)

async function onConnect() {
  const { pathname, search } = window.location
  const { authorize_url } = await connect.run({ return_to: pathname + search })
  window.location.assign(authorize_url)
}
</script>
