import { shallowRef, watch } from 'vue'

import { api, useQuery } from '@/api'
import type { Mail, ScreenedAddress } from '@/apps/mail/types'
import { READ_LIMIT } from '@/apps/mail/utils/conversationContent'
import { confirm } from '@/platform/feedback'
import { translate as __ } from '@/platform/translation'

const openInNewTab = (url: string) => window.open(url, '_blank', 'noopener,noreferrer')

export function useFirstTimeSenders(
  account: () => string,
  messages: () => Mail[],
  screened: () => ScreenedAddress[] | undefined,
) {
  const keyOf = (id: string) => `${account()}|${id}`
  const answer = useQuery(api.mail.messages.fromFirstTimeSenders, () => {
    const ids = messages().flatMap((mail) => (mail.id && !mail.draft ? mail.id : []))
    return account() && ids.length ? { account: account(), ids: ids.slice(-READ_LIMIT) } : false
  })
  const marked = shallowRef(new Set<string>())
  watch(
    () => answer.data,
    (ids) => {
      if (ids) marked.value = new Set(ids.map(keyOf))
    },
    { immediate: true },
  )

  const isFromTrustedDomain = (address: string) => {
    const domain = address.slice(address.lastIndexOf('@')).toLowerCase()
    return !!screened()?.some(
      ({ email, action }) => action === 'Accepted' && email.toLowerCase() === domain,
    )
  }
  const isFirstTime = (mail: Mail) =>
    marked.value.has(keyOf(mail.id)) && !mail.dsn_blob_id && !isFromTrustedDomain(mail.from_email)

  const agreed = new Set<string>()
  const askToOpen = (host: string, orBlock?: () => void) =>
    orBlock
      ? confirm({
          title: __('Unsubscribe on {0}?', [host]),
          message: __(
            'This sender is new to you, and you’ll need to finish on their site. If you don’t trust it, block the sender instead.',
          ),
          confirmLabel: __('Open site'),
          insteadOfCancel: { label: __('Block sender'), onClick: orBlock },
          caution: true,
        })
      : confirm({
          title: __('Open {0}?', [host]),
          message: __('This sender is new to you. Only continue if you trust this site.'),
          confirmLabel: __('Open anyway'),
          caution: true,
        })
  const openLink = async (mail: Mail, url: string, { orBlock }: { orBlock?: () => void } = {}) => {
    if (!isFirstTime(mail)) return void openInNewTab(url)
    const { host } = new URL(url)
    const agreement = `${mail.from_email.toLowerCase()} ${host}`
    if (!agreed.has(agreement)) {
      if (!(await askToOpen(host, orBlock))) return
      agreed.add(agreement)
    }
    openInNewTab(url)
  }

  return { isFirstTime, openLink }
}
