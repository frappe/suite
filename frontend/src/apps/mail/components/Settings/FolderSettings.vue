<template>
  <!-- The page's one action sits in its header, or in the bar on a phone, as every list tab's does. -->
  <SettingsPage :title="__('Folders')">
    <template #actions>
      <Button
        icon-left="lucide-plus"
        :label="isMobile ? __('New') : __('New folder')"
        :variant="isMobile ? 'ghost' : 'subtle'"
        :size="buttonSize"
        @click="editMailbox()"
      />
    </template>
    <!-- Rows as tall as a phone's other settings rows there, so each is an easy tap. -->
    <div v-if="managedMailboxes.length">
      <SettingsListRow
        v-for="mailbox in managedMailboxes"
        :key="mailbox.name"
        :title="mailbox._name"
        :options="mailboxOptions(mailbox)"
        @open="editMailbox(mailbox)"
      >
        <span
          class="text-ink-gray-6 flex min-w-0 flex-1 items-center gap-2 py-2 max-sm:gap-3 max-sm:py-3"
        >
          <Icon
            :name="getIcon(mailbox)"
            class="size-4 shrink-0"
            :class="mailbox.color ? FOLDER_ICON_COLOR_MAP[mailbox.color] : undefined"
          />
          <span class="text-ink-gray-8 truncate text-base">{{ mailbox._name }}</span>
          <Badge v-if="isHidden(mailbox)" :label="__('Hidden')" size="sm" />
        </span>
      </SettingsListRow>
    </div>

    <SettingsEmptyList
      v-else
      :title="__('No folders yet')"
      :description="__('Folders let you file your mail.')"
    />
    <FolderModal v-model="showFolderModal" :mailbox="selectedMailbox" />
    <DeleteFolderModal v-model="showDeleteFolderModal" :mailbox="selectedMailbox" />
  </SettingsPage>
</template>

<script setup lang="ts">
import { Badge, Button } from 'frappe-ui'
import { Icon } from 'frappe-ui/experimental'
import { Edit2, Eye, EyeOff, Trash2 } from 'lucide-vue-next'
import { computed, ref } from 'vue'

import { api, useMutation } from '@/api'
import DeleteFolderModal from '@/apps/mail/components/Modals/DeleteFolderModal.vue'
import FolderModal from '@/apps/mail/components/Modals/FolderModal.vue'
import { FOLDER_ICON_COLOR_MAP } from '@/apps/mail/constants'
import { userStore } from '@/apps/mail/stores/user'
import type { MailboxData } from '@/apps/mail/types'
import { getIcon } from '@/apps/mail/utils'
import { useScreenSize } from '@/apps/mail/utils/composables'
import SettingsEmptyList from '@/platform/settings/SettingsEmptyList.vue'
import SettingsListRow from '@/platform/settings/SettingsListRow.vue'
import SettingsPage from '@/platform/settings/SettingsPage.vue'

const { mailboxes } = userStore()
const { isMobile } = useScreenSize()
const buttonSize = computed(() => (isMobile.value ? 'md' : 'sm'))

const managedMailboxes = computed(() => mailboxes?.data ?? [])
const showFolderModal = ref(false)
const selectedMailbox = ref<MailboxData>()
const showDeleteFolderModal = ref(false)
const editMailbox = (mailbox?: MailboxData) => {
  selectedMailbox.value = mailbox
  showFolderModal.value = true
}
const updateFolder = useMutation(api.mail.mailboxes.subscribe)
// Hide for a folder that shows in the Mail sidebar, Show for one that is hidden
function visibilityOption(mailbox: MailboxData) {
  const { name } = mailbox
  if (mailbox.subscribed) {
    return {
      label: __('Hide'),
      icon: EyeOff,
      onClick: () => updateFolder.run({ name, subscribed: 0 }),
    }
  }

  return { label: __('Show'), icon: Eye, onClick: () => updateFolder.run({ name, subscribed: 1 }) }
}

function mailboxOptions(mailbox: MailboxData) {
  return [
    { label: __('Edit'), icon: Edit2, onClick: () => editMailbox(mailbox) },
    visibilityOption(mailbox),
    {
      label: __('Delete'),
      icon: Trash2,
      theme: 'red' as const,
      // A built-in folder, such as Inbox or Sent, has a role, and the server keeps it
      condition: () => !mailbox.role,
      onClick: () => {
        selectedMailbox.value = mailbox
        showDeleteFolderModal.value = true
      },
    },
  ]
}

// A hidden folder stays out of the Mail sidebar
function isHidden(mailbox: MailboxData) {
  return !mailbox.subscribed
}
</script>
