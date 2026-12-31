import { computed, shallowRef, watch } from 'vue'

import { api, useQuery } from '@/api'
import type { Mail, ScreenedAddress } from '@/apps/mail/types'
import { READ_LIMIT } from '@/apps/mail/utils/conversationContent'
import { confirm } from '@/platform/feedback'
import { translate as __ } from '@/platform/translation'

const openInNewTab = (url: string) => window.open(url, '_blank', 'noopener,noreferrer')

export function useFirstTimeSenders(
  account: () => string,
  messages: () => Mail[],
  isShown: (mail: Mail) => boolean,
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

  const accepts = (value: string) =>
    !!screened()?.some(
      ({ email, action }) => action === 'Accepted' && email.toLowerCase() === value,
    )
  const isFromTrustedDomain = (address: string) =>
    accepts(address.slice(address.lastIndexOf('@')).toLowerCase())
  const isFirstTime = (mail: Mail) =>
    marked.value.has(keyOf(mail.id)) && !mail.dsn_blob_id && !isFromTrustedDomain(mail.from_email)
  const vetted = shallowRef(new Set<string>())
  const vet = (email: string) =>
    (vetted.value = new Set([...vetted.value, keyOf(email.toLowerCase())]))
  const isVetted = (address: string) => vetted.value.has(keyOf(address)) || accepts(address)
  const isUnvetted = (mail: Mail) => isFirstTime(mail) && !isVetted(mail.from_email.toLowerCase())

  const warned = computed(() => {
    const earliest = new Map<string, string>()
    for (const mail of messages()) {
      if (!isUnvetted(mail) || !isShown(mail)) continue
      const address = mail.from_email.toLowerCase()
      if (!earliest.has(address)) earliest.set(address, mail.name)
    }
    return new Set(earliest.values())
  })

  const agreed = new Set<string>()
  const openLink = async (mail: Mail, url: string) => {
    if (!isFirstTime(mail)) return void openInNewTab(url)
    const { host } = new URL(url)
    const agreement = `${mail.from_email.toLowerCase()} ${host}`
    if (!agreed.has(agreement)) {
      const goAhead = await confirm({
        title: __('Open {0}?', [host]),
        message: __('This sender is new to you. Only continue if you trust this site.'),
        confirmLabel: __('Open anyway'),
        caution: true,
      })
      if (!goAhead) return
      agreed.add(agreement)
    }
    openInNewTab(url)
  }

  return { isFirstTime, warned, vet, openLink }
}
