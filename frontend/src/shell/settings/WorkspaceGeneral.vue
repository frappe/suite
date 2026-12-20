<template>
  <div class="flex flex-col gap-10">
    <div class="flex items-center gap-4">
      <WorkspaceLogoUploader v-model="logo" />
      <div class="flex min-w-0 flex-1 flex-col">
        <div class="relative -ms-1.5 inline-grid max-w-full self-start">
          <span
            class="invisible col-start-1 row-start-1 whitespace-pre border border-transparent ps-1.5 pe-7 py-1 text-xl-semibold"
            aria-hidden="true"
            >{{ name || __('Acme Inc.') }}</span
          >
          <input
            v-model="name"
            type="text"
            size="1"
            maxlength="20"
            class="col-start-1 row-start-1 w-full min-w-0 rounded-4 border border-transparent bg-transparent hover:border-outline-gray-2 ps-1.5 pe-7 py-1 text-xl-semibold text-ink-gray-8 placeholder-ink-gray-4 focus:border-outline-gray-4 focus:shadow-sm focus:outline-none focus:ring-0"
            :placeholder="__('Acme Inc.')"
            :disabled="saveWorkspace.isPending"
            @blur="saveName"
            @keydown.enter="($event.target as HTMLInputElement).blur()"
          />
          <div class="pointer-events-none absolute inset-y-0 end-0 flex items-center pe-2">
            <span class="lucide-pencil-line size-4 text-ink-gray-6" />
          </div>
        </div>
        <p class="text-base text-ink-gray-6 truncate">{{ host }}</p>
      </div>
    </div>
    <SettingsSection :title="__('Sharing')">
      <SettingsRow
        :title="__('Allow public links')"
        :description="
          __(
            'Let people share Drive files and folders with anyone using a link or make them public on the web. Turning this off pauses existing public links until you turn it back on.',
          )
        "
      >
        <Switch
          :model-value="allowPublicLinks"
          :disabled="savePublicLinks.isPending"
          :aria-label="__('Allow public links')"
          @update:model-value="setPublicLinks"
        />
      </SettingsRow>
    </SettingsSection>
    <SettingsSection :title="__('Calendar')">
      <SettingsRow
        :title="__('Week starts on')"
        :description="__('The first day of the week in everyone\'s calendar.')"
      >
        <Select
          :model-value="firstDayOfWeek"
          :options="WEEKDAY_OPTIONS"
          :disabled="saveWeekStart.isPending"
          @update:model-value="setWeekStart"
        />
      </SettingsRow>
    </SettingsSection>
  </div>
</template>

<script setup lang="ts">
import { Select, SettingsRow, Switch, toast } from 'frappe-ui'
import { ref, watch } from 'vue'

import { api, useMutation } from '@/api'
import SettingsSection from '@/platform/settings/SettingsSection.vue'
import { translate as __ } from '@/platform/translation'
import { useWorkspace } from '@/platform/workspace'
import WorkspaceLogoUploader from '@/shell/WorkspaceLogoUploader.vue'

const AUTOSAVE_TOAST_ID = 'suite-workspace-autosave'

type Weekday = 'Sunday' | 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday' | 'Saturday'

const WEEKDAY_OPTIONS: { label: string; value: Weekday }[] = [
  { label: __('Sunday'), value: 'Sunday' },
  { label: __('Monday'), value: 'Monday' },
  { label: __('Tuesday'), value: 'Tuesday' },
  { label: __('Wednesday'), value: 'Wednesday' },
  { label: __('Thursday'), value: 'Thursday' },
  { label: __('Friday'), value: 'Friday' },
  { label: __('Saturday'), value: 'Saturday' },
]

const { workspaceName, workspaceLogo, allowPublicLinks, firstDayOfWeek, setWorkspace } =
  useWorkspace()

const name = ref(workspaceName.value)
const logo = ref(workspaceLogo.value)
const host = window.location.host

const saveWorkspace = useMutation(api.suite.site.updateSettings, { silent: true })
const savePublicLinks = useMutation(api.suite.site.updateSettings, { silent: true })
const saveWeekStart = useMutation(api.suite.site.updateSettings, { silent: true })

async function save(message: string) {
  const nextName = name.value.trim()
  try {
    await saveWorkspace.run({ workspace_name: nextName, workspace_logo: logo.value })
    setWorkspace({ workspace_name: nextName, workspace_logo: logo.value })
    toast.success(message, { id: AUTOSAVE_TOAST_ID })
  } catch {
    logo.value = workspaceLogo.value
    toast.error(__('Could not save workspace'))
  }
}

async function setPublicLinks(enabled: boolean) {
  try {
    setWorkspace(await savePublicLinks.run({ allow_public_links: enabled }))
    toast.success(enabled ? __('Public links turned on') : __('Public links turned off'))
  } catch {
    toast.error(__('Could not change public links'))
  }
}

async function setWeekStart(value?: string | number | null) {
  const option = WEEKDAY_OPTIONS.find((candidate) => candidate.value === value)
  if (!option || option.value === firstDayOfWeek.value) return
  try {
    setWorkspace(await saveWeekStart.run({ first_day_of_the_week: option.value }))
    toast.success(__('Week now starts on {0}', [option.label]))
  } catch {
    toast.error(__('Could not change the first day of the week'))
  }
}

function saveName() {
  const next = name.value.trim()
  if (!next) {
    toast.error(__('Workspace name is required'))
    name.value = workspaceName.value
    return
  }
  if (next === workspaceName.value) return
  save(__('Workspace name saved'))
}

watch(logo, (next) => {
  if (next === workspaceLogo.value) return
  save(next ? __('Logo updated') : __('Logo removed'))
})
</script>
