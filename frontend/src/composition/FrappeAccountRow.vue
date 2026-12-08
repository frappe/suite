<template>
  <SettingsRow :title="__('ERPNext account')" :description>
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
      :loading="connecting.isPending"
      :disabled="!account.data"
      :size="buttonSize"
      @click="connect"
    />
  </SettingsRow>
</template>

<script setup lang="ts">
import { Button, SettingsRow } from 'frappe-ui'
import { computed } from 'vue'

import { api, useMutation } from '@/api'
import { useFrappeAccount, useFrappeConnect } from '@/platform/frappe-account'
import { useScreenSize } from '@/platform/phone-width'
import { translate as __ } from '@/platform/translation'

const { account, site, connectedAs } = useFrappeAccount()
const { connect, connecting } = useFrappeConnect()
const disconnect = useMutation(api.suite.frappeAccount.disconnect)
const { isMobile } = useScreenSize()
const buttonSize = computed(() => (isMobile.value ? 'md' : 'sm'))

const description = computed(() => {
  if (connectedAs.value) return __('Connected as {0}', [connectedAs.value])
  if (site.value)
    return __('Connect your account on {0} to see your holidays and leave in Calendar.', [
      site.value,
    ])
  if (account.error) return __('Could not check your ERPNext account. Try again later.')
  return undefined
})
</script>
