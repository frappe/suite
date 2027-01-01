import { toast } from 'frappe-ui'
import { ref, shallowReactive, watch } from 'vue'

import { api, client, type OutputOf } from '@/api'
import type { Mail } from '@/apps/mail/types'
import { commitAfterUndo } from '@/apps/mail/utils'
import { READ_LIMIT } from '@/apps/mail/utils/conversationContent'
import { translate as __ } from '@/platform/translation'

type Option = OutputOf<typeof api.mail.messages.unsubscribeOptions>[string]

export function useUnsubscribe(
  account: () => string,
  messages: () => Mail[],
  allowed: (mail: Mail) => boolean,
  openLink: (mail: Mail, url: string) => void,
) {
  const options = shallowReactive(new Map<string, Option>())
  const asked = new Set<string>()
  const keyOf = (owner: string, id: string) => `${owner}:${id}`
  const ask = async (owner: string, ids: string[]) => {
    ids.forEach((id) => asked.add(keyOf(owner, id)))
    try {
      const found = await client.query(
        api.mail.messages.unsubscribeOptions,
        { account: owner, ids },
        { cache: 'prefer' },
      )
      for (const [id, option] of Object.entries(found)) options.set(keyOf(owner, id), option)
    } catch {
      ids.forEach((id) => asked.delete(keyOf(owner, id)))
    }
  }
  watch(
    () => ({ owner: account(), ids: messages().flatMap((mail) => (allowed(mail) ? mail.id : [])) }),
    ({ owner, ids }) => {
      const unasked = ids.filter((id) => !asked.has(keyOf(owner, id)))
      for (let start = 0; start < unasked.length; start += READ_LIMIT)
        void ask(owner, unasked.slice(start, start + READ_LIMIT))
    },
    { immediate: true },
  )
  const held = ref(new Set<string>())
  const heldKey = (mail: Mail) => keyOf(account(), mail.id)

  const optionOf = (mail: Mail) =>
    allowed(mail) ? options.get(keyOf(account(), mail.id)) : undefined
  const offers = (mail: Mail) => !!optionOf(mail)
  const isUnsubscribed = (mail: Mail) =>
    held.value.has(heldKey(mail)) || !!optionOf(mail)?.unsubscribed

  const hold = (id: string, on: boolean) => {
    const next = new Set(held.value)
    if (on) next.add(id)
    else next.delete(id)
    held.value = next
  }

  const unsubscribe = (mail: Mail) => {
    const option = optionOf(mail)
    if (!option || isUnsubscribed(mail)) return
    if (!option.one_click && !option.mailto) {
      if (option.link) openLink(mail, option.link)
      return
    }
    const key = heldKey(mail)
    hold(key, true)
    commitAfterUndo({
      message: __('Unsubscribed'),
      removal: { kind: 'unsubscribe', account: account(), id: mail.id },
      restore: () => hold(key, false),
      onFailed: () =>
        toast.error(
          __('Could not unsubscribe'),
          option.link
            ? {
                action: {
                  label: __('Open their page'),
                  onClick: () => openLink(mail, option.link!),
                },
              }
            : undefined,
        ),
    })
  }

  return { offers, isUnsubscribed, unsubscribe }
}
