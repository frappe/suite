import { computed, ref } from 'vue'

import { api, client, useQuery } from '@/api'
import { userStore } from '@/apps/mail/stores/user'

interface Region {
  locale: string
  time_zone: string
}

const choice = ref<Region>()
let saves = 0
async function save(region: Region) {
  choice.value = region
  saves += 1
  try {
    await client.mutation(api.mail.settings.updateRegional, region)
  } catch {}

  saves -= 1
  if (saves === 0) {
    choice.value = undefined
  }
}

export function useRegionalPreferences() {
  const user = userStore().userResource
  const hasProvider = computed(() => !!user.data?.is_suite_cloud_configured)
  const regional = useQuery(api.mail.settings.regional, () => hasProvider.value && {})
  function shown(): Region | undefined {
    const saved = regional.data
    return choice.value ?? (saved && { locale: saved.locale, time_zone: saved.time_zone })
  }

  const region = computed(shown)
  async function change(field: keyof Region, value: unknown) {
    if (!region.value || typeof value !== 'string') return

    await save({ ...region.value, [field]: value })
  }

  return { hasProvider, regional, region, change }
}
