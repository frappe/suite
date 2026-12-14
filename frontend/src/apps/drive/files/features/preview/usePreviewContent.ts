import { useEventListener, useIntervalFn } from '@vueuse/core'
import { computed, onScopeDispose, ref, watch } from 'vue'

import { api, useQuery } from '@/api'
import { nodeContentUrl } from '@/apps/drive/client/nodes'
import { isRefusal } from '@/platform/transport'

const RENEW_BEFORE_EXPIRY_MS = 2 * 60_000
const RENEWAL_RETRY_MS = 30_000
const MIN_RENEWAL_MS = 60_000
const MAX_RENEWAL_MS = 10 * 60_000
const DOWNLOAD_RENEWAL_MS = 10 * 60_000

export function usePreviewContent(options: {
  node: () => string
  viaLink: () => boolean
  autoRenew: () => boolean
}) {
  const { node, viaLink } = options
  const revision = ref(0)
  const signedView = useQuery(api.drive.nodes.contentUrl, () =>
    viaLink() ? { node: node() } : false,
  )
  const signedDownload = useQuery(api.drive.nodes.contentUrl, () =>
    viaLink() ? { node: node(), download: true } : false,
  )
  useIntervalFn(() => viaLink() && void signedDownload.refetch(), DOWNLOAD_RENEWAL_MS)

  const shownUrl = ref('')
  let shownRenewsAt = 0
  let renewed = false
  let retries = 0
  let renewal: ReturnType<typeof setTimeout> | undefined
  let disposed = false

  function showSigned() {
    shownUrl.value = signedView.data?.url ?? ''
    const expires = signedView.data?.expires
    const left = expires ? expires * 1000 - Date.now() - RENEW_BEFORE_EXPIRY_MS : Infinity
    shownRenewsAt = Date.now() + Math.min(Math.max(left, MIN_RENEWAL_MS), MAX_RENEWAL_MS)
    retries = 0
  }
  watch(
    [node, () => signedView.data?.url],
    ([current], [previous]) => {
      if (current !== previous) {
        showSigned()
        renewed = false
      } else if (!shownUrl.value) showSigned()
    },
    { immediate: true },
  )

  const renews = computed(() => viaLink() && options.autoRenew() && !!shownUrl.value)
  function scheduleRenewal(delayMs: number) {
    clearTimeout(renewal)
    if (disposed || !renews.value) return
    renewal = setTimeout(() => void renewShown(), Math.max(0, delayMs))
  }
  async function renewShown() {
    clearTimeout(renewal)
    const asked = node()
    try {
      await signedView.refetch()
    } catch (error) {
      if (disposed || node() !== asked) return
      if (isRefusal(error)) shownUrl.value = ''
      else {
        retries += 1
        scheduleRenewal(Math.min(RENEWAL_RETRY_MS * retries, MIN_RENEWAL_MS))
      }
      return
    }
    if (disposed || node() !== asked) return
    showSigned()
    scheduleRenewal(shownRenewsAt - Date.now())
  }
  watch(
    [renews, shownUrl],
    ([renewing]) => {
      if (renewing) scheduleRenewal(shownRenewsAt - Date.now())
      else clearTimeout(renewal)
    },
    { immediate: true },
  )
  useEventListener(document, 'visibilitychange', () => {
    if (document.visibilityState === 'visible' && renews.value && Date.now() >= shownRenewsAt)
      void renewShown()
  })
  onScopeDispose(() => {
    disposed = true
    clearTimeout(renewal)
  })

  const url = computed(() =>
    viaLink() ? shownUrl.value : nodeContentUrl(node(), { revision: revision.value }),
  )
  const downloadUrl = computed(() =>
    viaLink()
      ? (signedDownload.data?.url ?? '')
      : nodeContentUrl(node(), { download: true, revision: revision.value }),
  )
  const signingFailed = computed(
    () => viaLink() && !shownUrl.value && signedView.status === 'error',
  )

  const mediaFailed = ref(false)
  watch(url, () => (mediaFailed.value = false))
  let resumeAt: number | null = null
  async function loadFailed(event?: Event) {
    if (!viaLink() || renewed) {
      mediaFailed.value = true
      return
    }
    renewed = true
    const player = event?.currentTarget
    resumeAt = player instanceof HTMLMediaElement ? player.currentTime : null
    await renewShown()
  }
  function mediaLoaded(event: Event) {
    renewed = false
    const player = event.currentTarget
    if (resumeAt !== null && player instanceof HTMLMediaElement) player.currentTime = resumeAt
    resumeAt = null
  }

  async function replaced() {
    revision.value += 1
    if (viaLink()) await Promise.all([renewShown(), signedDownload.refetch()])
  }

  return { url, downloadUrl, signingFailed, mediaFailed, loadFailed, mediaLoaded, replaced }
}
