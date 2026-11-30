import type { MailReaction } from '@/apps/mail/types'

export interface ReactionGroup {
  emoji: string
  count: number
  mine: boolean
  who: string
}

export const emojiKey = (emoji: string) => emoji.replaceAll('️', '')

export function groupReactions(
  reactions: MailReaction[] | undefined,
  ownEmails: Set<string>,
  t: (text: string) => string = (text) => text,
): ReactionGroup[] {
  const groups = new Map<string, { emoji: string; names: string[]; mine: boolean }>()

  for (const reaction of reactions ?? []) {
    const key = emojiKey(reaction.emoji)
    const group = groups.get(key) ?? { emoji: reaction.emoji, names: [], mine: false }

    if (ownEmails.has((reaction.from_email ?? '').toLowerCase())) {
      group.mine = true
      group.names.unshift(t('You'))
    } else {
      group.names.push(reaction.from_name || reaction.from_email || t('Someone'))
    }

    groups.set(key, group)
  }

  return [...groups.values()].map(({ emoji, names, mine }) => ({
    emoji,
    mine,
    count: names.length,
    who: names.join(', '),
  }))
}

export function hasReacted(
  reactions: MailReaction[] | undefined,
  emoji: string,
  ownEmails: Set<string>,
): boolean {
  return (reactions ?? []).some(
    (reaction) =>
      emojiKey(reaction.emoji) === emojiKey(emoji) &&
      ownEmails.has((reaction.from_email ?? '').toLowerCase()),
  )
}
