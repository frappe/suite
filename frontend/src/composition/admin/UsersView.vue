<template>
  <LoadFailed
    v-if="storage.status === 'error' && !storage.data"
    :title="__('Could not load users')"
    :retry="() => storage.refetch()"
  />
  <MailAdminUsers v-else :has-mail-directory="storage.data?.has_mail_directory ?? null">
    <template #local-actions>
      <template v-if="storage.data">
        <Button variant="subtle" :label="__('Invite users')" @click="users?.invite()" />
        <Button :label="__('Add user')" @click="users?.add()">
          <template #prefix>
            <span class="lucide-user-plus size-4" aria-hidden="true" />
          </template>
        </Button>
      </template>
    </template>
    <template #tabs><UsersTabs /></template>
    <template #users>
      <LocalUsers
        ref="users"
        embedded
        :status="route.query.status"
        :initial-transfer-user="
          storage.data?.has_mail_directory &&
          route.query.action === 'transfer' &&
          typeof route.query.user === 'string'
            ? route.query.user
            : undefined
        "
      >
        <template #lead><UsersTabs v-if="storage.data?.has_mail_directory" /></template>
      </LocalUsers>
    </template>
  </MailAdminUsers>
</template>

<script setup lang="ts">
import { Button } from 'frappe-ui'
import { useTemplateRef } from 'vue'
import { useRoute } from 'vue-router'

import { api, useQuery } from '@/api'
import type { loadMailAdminUsers } from '@/apps/mail'
import { LoadFailed } from '@/platform/load-failed'

import LocalUsers from './LocalUsersView.vue'
import UsersTabs from './UsersTabs.vue'

const { MailAdminUsers } = defineProps<{
  MailAdminUsers: Awaited<ReturnType<typeof loadMailAdminUsers>>['default']
}>()

const storage = useQuery(api.suite.storage.get)
const route = useRoute()
const users = useTemplateRef('users')
</script>
