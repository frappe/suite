import { computed } from 'vue'

import { api, useMutation, useQuery } from '@/api'

export function useUnreadNotifications() {
  const count = useQuery(api.drive.notifications.unreadCount, {})
  const markAll = useMutation(api.drive.notifications.markAllRead)
  const unread = computed(() => count.data?.unread ?? 0)

  async function markAllRead() {
    if (!unread.value) return
    await markAll.run({ all: true })
  }

  return { unread, markAllRead, markingAll: computed(() => markAll.isPending) }
}

export function unreadLabel(unread: number): string {
  return unread > 99 ? '99+' : String(unread)
}
