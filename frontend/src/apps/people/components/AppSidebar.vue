<template>
  <AreaSidebar area="people" :title="__('Contacts')">
    <AccountSwitcher
      :accounts="accounts"
      :active-id="store.accountId"
      :label="accountName || __('Account')"
      @select="switchAccount"
    />
    <SidebarSection class="!mt-4">
      <SidebarItem :label="__('Back to Mail')" :icon="ArrowLeft" route="/mail" />
      <SidebarItem
        v-for="item in items"
        :key="item.route.name"
        :label="item.label"
        :icon="item.icon"
        :route="item.route"
        :active="item.activeFor.includes(String(route.name))"
      />
    </SidebarSection>
  </AreaSidebar>
</template>

<script setup lang="ts">
import ArrowLeft from '~icons/lucide/arrow-left'
import BookUser from '~icons/lucide/book-user'
import ContactRound from '~icons/lucide/contact-round'
import { SidebarItem, SidebarSection } from 'frappe-ui'
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { userStore } from '@/apps/people/stores/user'
import { AccountSwitcher, AreaSidebar } from '@/platform/area-sidebar'

const route = useRoute()
const router = useRouter()
const store = userStore()

const accounts = computed(() => store.userResource.data?.accounts ?? [])
const accountName = computed(
  () => accounts.value.find((a: { id: string }) => a.id === store.accountId)?._name ?? '',
)

const listFor = (name: string) =>
  name.startsWith('people-address-book') ? 'people-address-books' : 'people-contacts'
const switchAccount = (accountId: string) =>
  router.push({ name: listFor(String(route.name)), params: { accountId } })

const items = computed(() => [
  {
    label: __('Contacts'),
    icon: ContactRound,
    route: { name: 'people-contacts', params: { accountId: store.accountId } },
    activeFor: ['people-contacts', 'people-contact'],
  },
  {
    label: __('Address Books'),
    icon: BookUser,
    route: { name: 'people-address-books', params: { accountId: store.accountId } },
    activeFor: ['people-address-books', 'people-address-book'],
  },
])
</script>
