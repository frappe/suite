import { computed } from 'vue'

import { api, useQuery } from '@/api'
import type { PaletteSearch, PaletteSearchSource } from '@/platform/contracts'
import { translate as __ } from '@/platform/translation'

const RESULT_LIMIT = 5

function useRoomSearch(term: () => string | false): PaletteSearch {
  const found = useQuery(api.meet.rooms.search, () => {
    const text = term()
    return text ? { q: text } : false
  })
  const results = computed(() =>
    (found.data ?? []).slice(0, RESULT_LIMIT).map((room) => ({
      id: room.name,
      title: room.title || room.name,
      icon: 'lucide-video text-ink-gray-7',
      to: `/meet/${encodeURIComponent(room.name)}`,
    })),
  )
  return {
    get results() {
      return results.value
    },
    get isFetching() {
      return found.isFetching
    },
    cancel: () => found.cancel(),
  }
}

export const meetPaletteSearch: PaletteSearchSource = {
  area: 'meet',
  label: () => __('Meet'),
  use: useRoomSearch,
}
