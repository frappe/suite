import { toast } from 'frappe-ui'
import { computed, ref } from 'vue'

import { api, useQuery } from '@/api'
import type { Mail } from '@/apps/mail/types'
import { commitAfterUndo } from '@/apps/mail/utils'
import { translate as __ } from '@/platform/translation'

export function useUnsubscribe(
  account: () => string,
  messages: () => Mail[],
  allowed: (mail: Mail) => boolean,
) {
  const ids = computed(() =>
    messages()
      .filter(allowed)
      .map((mail) => mail.id),
  )
  const options = useQuery(api.mail.messages.unsubscribeOptions, () =>
    ids.value.length ? { account: account(), ids: ids.value } : false,
  )
  const held = ref(new Set<string>())
  const heldKey = (mail: Mail) => `${account()}:${mail.id}`

  const optionOf = (mail: Mail) => (allowed(mail) ? options.data?.[mail.id] : undefined)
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
      if (option.link) window.open(option.link, '_blank', 'noopener')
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
                  onClick: () => window.open(option.link!, '_blank', 'noopener'),
                },
              }
            : undefined,
        ),
    })
  }

  return { offers, isUnsubscribed, unsubscribe }
}
