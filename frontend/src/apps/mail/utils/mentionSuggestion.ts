import { SuggestionExtension } from 'frappe-ui/editor'

import { api, client, type OutputOf } from '@/api'
import MentionList from '@/apps/mail/components/Controls/MentionList.vue'

export interface MentionCandidate {
  email: string
  display_name?: string
  image?: string
}

type EmailSuggestion = OutputOf<typeof api.mail.contacts.suggest>[number]

const SEARCH_DEBOUNCE = 200

const createContactSearch = (account: () => string) => {
  let pending: ReturnType<typeof setTimeout> | undefined
  let latest = 0

  return (text: string) =>
    new Promise<MentionCandidate[]>((resolve) => {
      if (pending) clearTimeout(pending)
      if (!text) return resolve([])

      const query = ++latest
      pending = setTimeout(async () => {
        let suggestions: EmailSuggestion[] = []
        try {
          suggestions = await client.query(api.mail.contacts.suggest, {
            account: account(),
            text,
          })
        } catch {}

        if (query !== latest) return
        resolve(
          suggestions.map((suggestion) => ({
            email: suggestion.email,
            display_name: suggestion.name || undefined,
            image: suggestion.user_image ?? undefined,
          })),
        )
      }, SEARCH_DEBOUNCE)
    })
}

export const createMentionSuggestion = ({
  account,
  onSelect,
}: {
  account: () => string
  onSelect: (contact: MentionCandidate) => void
}) => {
  const search = createContactSearch(account)

  return SuggestionExtension.configure<MentionCandidate>({
    name: 'mailMentionSuggestion',
    trigger: '@',
    listComponent: MentionList,
    items: search,
    command: ({ editor, range, item }) => {
      editor
        .chain()
        .focus()
        .insertContentAt(range, [
          {
            type: 'mention',
            attrs: { id: item.email, label: item.display_name || item.email },
          },
          { type: 'text', text: ' ' },
        ])
        .run()

      onSelect(item)
    },
    allowSpaces: false,
    floatingOptions: { placement: 'bottom-start', offset: [0, 8] },
  })
}
