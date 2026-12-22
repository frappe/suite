<template>
  <div>
    <SidebarSection v-if="hasLocations" :label="__('Locations')" class="!mt-0">
      <SidebarItem
        v-if="roots?.personal !== null"
        :label="__('My files')"
        icon="lucide-folder"
        route="/drive"
        :active="current === 'personal'"
        v-bind="dropAttrs(roots?.personal?.node)"
      />
      <SidebarItem
        v-if="roots?.organization"
        :label="locationLabel('organization')"
        icon="lucide-building-2"
        route="/drive/organization"
        :active="current === 'organization'"
        v-bind="dropAttrs(roots.organization.node)"
      />
    </SidebarSection>
    <SidebarSection :label="__('Views')" :class="hasLocations ? '!mt-4' : '!mt-0'">
      <SidebarItem
        :label="__('Shared with me')"
        icon="lucide-users"
        route="/drive/shared-with-me"
        :active="current === 'shared'"
      />
      <SidebarItem :label="__('Recent')" icon="lucide-clock-3" route="/drive/recent" />
      <SidebarItem :label="__('Starred')" icon="lucide-star" route="/drive/starred" />
      <SidebarItem
        v-if="hasLocations"
        :label="__('Trash')"
        icon="lucide-trash-2"
        route="/drive/trash"
        :active="current === 'trash' || undefined"
        v-bind="dropAttrs(TRASH_TARGET)"
      />
    </SidebarSection>
    <AreaSidebarFooter>
      <StorageMeter />
    </AreaSidebarFooter>
  </div>
</template>

<script setup lang="ts">
import { SidebarItem, SidebarSection } from 'frappe-ui'
import { computed } from 'vue'
import { useRoute } from 'vue-router'

import { api, useQuery } from '@/api'
import { bootRoots } from '@/apps/drive/client/roots'
import StorageMeter from '@/apps/drive/files/features/StorageMeter.vue'
import { TRASH_TARGET, type DragMove } from '@/apps/drive/files/features/useDragMove'
import {
  locationLabel,
  locationOf,
  openedFromLink,
  type FilesLocation,
} from '@/apps/drive/files/internal/locations'
import { AreaSidebarFooter } from '@/platform/area-sidebar'
import { translate as __ } from '@/platform/translation'

const props = defineProps<{
  drag?: DragMove
}>()
const route = useRoute()
const discovered = useQuery(api.drive.roots.list, {})
const booted = bootRoots()
const roots = computed(() => discovered.data ?? booted)
const hasLocations = computed(() => roots.value?.personal !== null || !!roots.value.organization)
const folderId = computed(() =>
  route.name === 'files-folder' ? String(route.params.node ?? '') : '',
)
const folder = useQuery(api.drive.nodes.get, () =>
  folderId.value ? { node: folderId.value, expand: 'access,breadcrumbs' } : false,
)

const current = computed<FilesLocation | 'trash' | null>(() => {
  if (route.name === 'files') return 'personal'
  if (route.name === 'files-organization') return 'organization'
  if (route.name === 'files-shared-with-me') return 'shared'
  if (!folderId.value || !folder.data) return null
  if (folder.data.state === 'Trashed') return 'trash'
  if (openedFromLink(folder.data, roots.value)) return null
  return locationOf(folder.data, roots.value)
})

function dropAttrs(key: string | undefined) {
  const target = props.drag && key ? key : undefined
  return {
    'data-drop-target': target,
    class:
      target && props.drag?.accepts(target)
        ? '!bg-surface-blue-2 ring-1 ring-inset ring-outline-blue-3'
        : undefined,
  }
}
</script>
