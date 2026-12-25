import { heldHere, undoingHere } from '@/apps/mail/utils/runningActs'
import type { OwnerRegistration, Policy } from '@/platform/server-state'

function screeningPolicy(remove: boolean) {
  return {
    effects: {
      invalidates: [
        'mail.get_screened_addresses',
        'mail.get_mailboxes',
        'mail.get_unified_folders',
        'mail.inbox_summary',
      ],
      optimisticReads: {
        references: ['mail.get_screened_addresses'],
        update(input: unknown, queryInput: unknown, data: unknown) {
          if (
            !isRecord(input) ||
            typeof input.account !== 'string' ||
            !Array.isArray(input.emails) ||
            !input.emails.every((email): email is string => typeof email === 'string')
          )
            return undefined
          if (!isRecord(queryInput) || queryInput.account !== input.account || !Array.isArray(data))
            return undefined
          const addresses = new Set(input.emails.map((email) => email.toLowerCase()))
          const kept = data.filter(
            (row) =>
              !isRecord(row) ||
              typeof row.email !== 'string' ||
              !addresses.has(row.email.toLowerCase()),
          )
          if (remove) return kept
          const action = typeof input.action === 'string' ? input.action : 'Spam'
          return [
            ...kept,
            ...input.emails.map((email) => ({ email, action, creation: '', modified: '' })),
          ]
        },
      },
    },
  }
}

export const registration: OwnerRegistration = {
  policy<I, O>(reference: {
    id: string
    kind?: 'query' | 'mutation'
    publicName?: string
  }): Policy<I, O> {
    if (reference.id === 'screen_email_addresses') return screeningPolicy(false)
    if (reference.id === 'unscreen_email_addresses') return screeningPolicy(true)
    if (['block_senders', 'junk_senders_inbox_mail'].includes(reference.id))
      return messagePolicy<I, O>(reference.id)
    if (reference.id === 'unsubscribe_mail')
      return {
        effects: { matches: matchingAccount, invalidates: ['mail.get_unsubscribe_options'] },
      }
    if (reference.id === 'create_calendar_import' || reference.id === 'create_calendar_export')
      return { effects: { invalidates: ['mail.ongoing_calendar_exchange', 'mail.exchange_list'] } }
    if (
      [
        'add_participant_identity',
        'update_participant_identity',
        'delete_participant_identities',
      ].includes(reference.id)
    )
      return { effects: { invalidates: ['mail.get_participant_identities'] } }
    if (['signup', 'resend_otp', 'verify_otp', 'send_reset_password_link'].includes(reference.id))
      return { effects: 'none' }
    if (reference.id === 'attach_drive_files') return { effects: 'none' }
    if (reference.id === 'sync_changes') return { effects: 'none' }
    if (reference.id === 'create_account')
      return {
        effects: {
          invalidates: [
            'mail.get_account_request',
            'mail.get_account_setup_options',
            'mail.get_user_info',
          ],
        },
      }
    if (['create_mailbox', 'update_mailbox', 'delete_mailbox'].includes(reference.id))
      return {
        effects: {
          matches: matchingAccount,
          invalidates: ['mail.get_mailboxes', 'mail.get_unified_folders', 'mail.get_sieve_scripts'],
        },
      }
    if (
      [
        'create_sieve_script',
        'update_sieve_script',
        'delete_sieve_script',
        'create_automation_script',
        'rebuild_automation_script_for_account',
      ].includes(reference.id)
    )
      return {
        effects: {
          invalidates: [
            'mail.get_sieve_scripts',
            'mail.get_mailboxes',
            'mail.get_vacation_response',
          ],
        },
      }
    if (reference.id === 'update_vacation_response')
      return {
        effects: {
          matches: matchingAccount,
          invalidates: ['mail.get_vacation_response', 'mail.get_sieve_scripts'],
        },
      }
    if (reference.id === 'set_signature')
      return { effects: { invalidates: ['mail.get_identities'] } }
    if (reference.id === 'screen_email_address') return screeningPolicy(false)
    if (
      [
        'create_mail_import',
        'create_mail_export',
        'create_contacts_import',
        'create_contacts_export',
      ].includes(reference.id)
    )
      return { effects: { invalidates: ['mail.ongoing_exchange', 'mail.exchange_list'] } }
    if (reference.id === 'update_preferences')
      return {
        effects: {
          invalidates: (input) =>
            isRecord(input) && ('inbox_tabs' in input || 'split_inbox' in input)
              ? [
                  'mail.get_user_info',
                  'mail.get_threads',
                  'mail.get_unified_threads',
                  'mail.get_tab_counts',
                  'mail.get_unified_tab_counts',
                ]
              : ['mail.get_user_info'],
          optimisticReads: {
            references: ['mail.get_user_info'],
            update(input, _query, data) {
              return isRecord(input) && isRecord(data) ? { ...data, ...input } : undefined
            },
          },
        },
      }
    if (reference.id === 'update_credentials')
      return {
        effects: {
          invalidates: [
            'mail.credentials',
            'mail.get_user_info',
            'mail.get_calendar_client_config',
            'mail.get_mail_client_config',
          ],
        },
      }

    if (reference.id === 'update_regional_preferences') {
      return {
        effects: {
          invalidates: ['mail.regional_preferences'],
          optimisticReads: {
            references: ['mail.regional_preferences'],
            update(input, _query, data) {
              if (!isRecord(input) || !isRecord(data)) {
                return undefined
              }

              return { ...data, ...input }
            },
          },
        },
      }
    }

    if (reference.id === 'update_account_preferences')
      return {
        effects: {
          invalidates: [
            'mail.account_preferences',
            'mail.get_user_info',
            'mail.get_mailboxes',
            'mail.get_sieve_scripts',
          ],
          matches: matchingAccount,
          optimisticReads: {
            references: ['mail.get_user_info'],
            update(input, _query, data) {
              if (
                !isRecord(input) ||
                !isRecord(input.changes) ||
                !isRecord(data) ||
                !Array.isArray(data.accounts)
              )
                return undefined
              const changes = input.changes
              return {
                ...data,
                accounts: data.accounts.map((account) =>
                  isRecord(account) && account.id === input.account
                    ? { ...account, ...changes }
                    : account,
                ),
              }
            },
          },
        },
      }
    if (reference.id === 'subscribe_mailbox')
      return { effects: { invalidates: ['mail.get_mailboxes', 'mail.get_unified_folders'] } }
    if (
      reference.kind === 'mutation' &&
      ['credentials.', 'admin.credentials.'].some((prefix) =>
        reference.publicName?.startsWith(prefix),
      )
    )
      return {
        effects: { invalidates: ['mail.get_own_credentials', 'mail.get_member_credentials'] },
      }
    if (reference.kind === 'mutation' && reference.publicName?.startsWith('providerImports.'))
      return {
        effects: {
          invalidates: ['mail.get_provider_imports', 'mail.get_provider_import_history'],
        },
      }
    if (reference.kind === 'mutation' && reference.publicName?.startsWith('admin.')) {
      if (reference.id === 'change_member_password') return { effects: 'none' }
      const domain = reference.publicName.startsWith('admin.domains.')
      const readers = domain
        ? [
            'get_domains',
            'get_domain',
            'get_enabled_domains',
            'get_domain_ownership_record',
            'get_domain_dns_zone',
            'get_domain_dns_csv',
            'get_domain_dns_json',
          ]
        : [
            'invite',
            'get_members',
            'get_member',
            'get_accounts',
            'get_account_requests',
            'get_groups',
            'get_group',
            'get_mailing_lists',
            'get_mailing_list',
            'get_mailing_list_recipients',
          ]
      return {
        effects: {
          invalidates: [
            ...[...readers, 'get_overview'].map((id) => `mail.${id}`),
            'suite.users_get',
            'suite.account_get',
            'suite.storage_get',
          ],
          matches: matchingAdminTarget,
        },
      }
    }
    if (['add_identity', 'delete_identity_names'].includes(reference.id))
      return { effects: { invalidates: ['mail.get_identities'] } }
    if (['save_identity', 'update_signature'].includes(reference.id))
      return { effects: { invalidates: ['mail.signatures', 'mail.get_identities'] } }
    if (['create_signature', 'delete_signature'].includes(reference.id))
      return { effects: { invalidates: ['mail.signatures'] } }
    if (
      reference.kind === 'mutation' &&
      (reference.publicName?.startsWith('contacts.') ||
        reference.publicName?.startsWith('addressBooks.'))
    )
      return {
        effects: {
          matches: matchingAccount,
          invalidates: [
            'mail.contact',
            'mail.book',
            'mail.get_contact_cards',
            'mail.get_contacts',
            'mail.get_address_books',
            'mail.get_address_book_contact_count',
            'mail.get_email_suggestions',
          ],
        },
      }
    if (
      (reference.kind === 'mutation' &&
        ['messages.', 'conversations.', 'screener.', 'scheduled.'].some((prefix) =>
          reference.publicName?.startsWith(prefix),
        )) ||
      reference.id === 'empty_user_mailbox'
    )
      return messagePolicy<I, O>(reference.id, reference.publicName)
    if (reference.kind === 'mutation' && reference.publicName?.startsWith('push.'))
      return { effects: { invalidates: ['mail.fetch_push_subscriptions'] } }
    return { staleTime: 30_000 }
  },
}

function isRecord<Value>(value: Value): value is Value & Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function matchingAccount(input: unknown, queryInput: unknown): boolean {
  return (
    !isRecord(input) ||
    !isRecord(queryInput) ||
    !('account' in queryInput) ||
    (!input.account && typeof input.folder === 'string') ||
    input.account === queryInput.account ||
    (!input.account && namedAccounts(input).includes(queryInput.account))
  )
}

function namedAccounts(input: Record<string, unknown>): unknown[] {
  if (!Array.isArray(input.names)) return []
  return input.names.flatMap((name) =>
    typeof name === 'string' && name.includes('|') ? [name.split('|')[0]] : [],
  )
}

function matchingAdminTarget(input: unknown, queryInput: unknown): boolean {
  if (!isRecord(input) || !isRecord(queryInput)) return true
  for (const field of ['domain_id', 'member_id', 'group_id', 'list_id']) {
    const target = queryInput[field]
    if (typeof target !== 'string') continue
    if (typeof input[field] === 'string') return input[field] === target
    for (const values of [
      input.ids,
      input.names,
      input.account_ids,
      input.group_ids,
      input.list_ids,
    ]) {
      if (Array.isArray(values)) return values.includes(target)
    }
  }
  return true
}

const messageReaders = [
  'get_threads',
  'get_unified_threads',
  'open_conversation',
  'search_mails',
  'count_junk_and_trash_matches',
  'get_recent_threads_from',
  'get_mailboxes',
  'get_unified_folders',
  'get_tab_counts',
  'get_unified_tab_counts',
  'get_all_inbox_unread_count',
  'inbox_summary',
].map((id) => `mail.${id}`)

const countReaders = [
  'get_mailboxes',
  'get_unified_folders',
  'get_tab_counts',
  'get_unified_tab_counts',
  'get_all_inbox_unread_count',
  'inbox_summary',
].map((id) => `mail.${id}`)
const peopleReaders = ['get_contacts', 'get_contact_cards', 'get_email_suggestions'].map(
  (id) => `mail.${id}`,
)
const outgoingReaders = ['get_submissions', 'get_scheduled_mail'].map((id) => `mail.${id}`)

const FILINGS = ['file_mails', 'snooze_mails', 'unsnooze_mails']

function messageInvalidates(id: string, publicName: string | undefined, input: unknown) {
  const sends =
    isRecord(input) &&
    ((id === 'create_mail' && !input.save_as_draft) ||
      (id === 'update_draft_mail' && !!input.submit))
  const acting = id === 'act_on_conversations' && isRecord(input) ? input.action : undefined
  if (acting && isRecord(input) && heldHere(input.account, input.thread_ids)) return []
  if (id === 'undo_conversation_action' && isRecord(input) && undoingHere(input.token)) return []
  if (id === 'set_mails_seen' || acting === 'read' || acting === 'unread') return countReaders
  if (acting === 'star' || acting === 'unstar') return []
  if (id === 'set_flagged')
    return ['mail.get_threads', 'mail.get_unified_threads', 'mail.search_mails']
  if ((id === 'create_mail' || id === 'update_draft_mail') && !sends)
    return id === 'create_mail' ? ['mail.get_mailboxes'] : []
  const readers = [...messageReaders]
  if (sends || ['remind_if_no_reply', 'cancel_reply_reminder'].includes(id))
    readers.push('mail.get_reply_reminder')
  if (sends || publicName?.startsWith('scheduled.')) readers.push(...outgoingReaders)
  if (sends) readers.push(...peopleReaders)
  if (
    publicName?.startsWith('screener.') ||
    ['block_senders', 'junk_senders_inbox_mail'].includes(id) ||
    (isRecord(input) && !!input.screen_action)
  )
    readers.push('mail.get_screened_addresses')
  return readers
}

const stateAfter = (action: string) => {
  if (action === 'read' || action === 'unread') return { seen: action === 'read' ? 1 : 0 }
  if (action === 'star' || action === 'unstar') return { flagged: action === 'star' ? 1 : 0 }
  return undefined
}

function actedRows(input: Record<string, unknown>, queryInput: unknown, data: unknown) {
  if (!isRecord(queryInput) || !isRecord(data) || !Array.isArray(data.rows)) return undefined
  if (heldHere(input.account, input.thread_ids)) return undefined
  const threads = new Set(Array.isArray(input.thread_ids) ? input.thread_ids : [])
  const touched = (row: unknown): row is Record<string, unknown> =>
    isRecord(row) &&
    threads.has(row.thread_id) &&
    (typeof row.account !== 'string' || row.account === input.account)
  const action = typeof input.action === 'string' ? input.action : ''
  const listed = (row: Record<string, unknown>) =>
    typeof queryInput.mailbox === 'string'
      ? queryInput.mailbox
      : typeof row.view_mailbox === 'string'
        ? row.view_mailbox
        : ''
  const patch = (row: Record<string, unknown>) => {
    const state = stateAfter(action)
    if (state) return { ...row, ...state }
    if ((action === 'pin' || action === 'unpin') && listed(row) === input.mailbox)
      return { ...row, pinned: action === 'pin' ? 1 : 0 }
    return row
  }
  const filters = typeof queryInput.filter_by === 'string' ? queryInput.filter_by.split(',') : []
  const starredList =
    queryInput.mailbox === 'starred' ||
    queryInput.folder === 'starred' ||
    (filters.includes('starred') && !filters.includes('unread'))
  const leaves =
    (typeof input.leaves === 'string' &&
      (input.leaves === queryInput.mailbox || input.leaves === queryInput.folder)) ||
    (action === 'unstar' && starredList)
  const rows = data.rows.flatMap((row) => {
    if (!touched(row)) return [row]
    return leaves ? [] : [patch(row)]
  })
  return { ...data, rows }
}

function messagePolicy<I, O>(id: string, publicName?: string): Policy<I, O> {
  return {
    effects: {
      matches: matchingAccount,
      invalidates: (input: I) => messageInvalidates(id, publicName, input),
      optimisticReads: {
        references: messageReaders,
        update(input, queryInput, data) {
          if (!isRecord(input) || !matchingAccount(input, queryInput)) return undefined
          if (id === 'act_on_conversations') return actedRows(input, queryInput, data)
          const ids = new Set(Array.isArray(input.ids) ? input.ids : [])
          if (Array.isArray(input.names))
            for (const name of input.names)
              if (typeof name === 'string') ids.add(name.split('|').at(-1))
          if (typeof input.id === 'string') ids.add(input.id)
          if (
            ['allow_screening_senders', 'screen_out_senders'].includes(id) &&
            Array.isArray(data) &&
            Array.isArray(input.from_emails)
          ) {
            const senders = new Set(input.from_emails)
            return data.filter((row) => !isRecord(row) || !senders.has(row.from_email))
          }
          if (id === 'dismiss_returned_mail' && Array.isArray(input.thread_ids)) {
            const cleared = new Set(input.thread_ids)
            const settle = (row: unknown) =>
              isRecord(row) &&
              cleared.has(row.thread_id) &&
              (typeof row.account !== 'string' || row.account === input.account)
                ? { ...row, returned: 0, no_reply: 0 }
                : row
            if (Array.isArray(data)) return data.map(settle)
            if (isRecord(data) && Array.isArray(data.rows))
              return { ...data, rows: data.rows.map(settle) }
            return undefined
          }
          const field =
            id === 'set_mails_seen'
              ? 'seen'
              : id === 'set_flagged'
                ? 'flagged'
                : id === 'pin_mails'
                  ? 'pinned'
                  : undefined
          const pinFolder = typeof input.mailbox === 'string' ? input.mailbox : undefined
          const listFolder =
            isRecord(queryInput) && typeof queryInput.mailbox === 'string'
              ? queryInput.mailbox
              : undefined
          const pinnedIn = (m: Record<string, unknown>) => {
            const folders = (Array.isArray(m.pinned_in) ? m.pinned_in : []).filter(
              (folder) => folder !== pinFolder,
            )
            return input.pinned && pinFolder ? [...folders, pinFolder] : folders
          }
          const own = (row: Record<string, unknown>, touched: boolean) => {
            if (field !== 'pinned')
              return field && ids.has(row.id) ? { [field]: input[field] ? 1 : 0 } : {}
            const pins: Record<string, unknown> =
              ids.has(row.id) && 'pinned_in' in row ? { pinned_in: pinnedIn(row) } : {}
            const listed =
              listFolder ?? (typeof row.view_mailbox === 'string' ? row.view_mailbox : '')
            if (touched && 'pinned' in row && listed === pinFolder)
              pins.pinned = input.pinned ? 1 : 0
            return pins
          }
          const patch = <Row>(row: Row): Row | Record<string, unknown> => {
            if (
              !field ||
              !isRecord(row) ||
              (typeof row.account === 'string' &&
                typeof input.account === 'string' &&
                row.account !== input.account)
            )
              return row
            return { ...row, ...own(row, ids.has(row.id)) }
          }
          if (field) {
            if (Array.isArray(data)) return data.map(patch)
            if (isRecord(data) && Array.isArray(data.rows))
              return { ...data, rows: data.rows.map(patch) }
          }
          if (!isRecord(queryInput) || !isRecord(data) || !Array.isArray(data.rows))
            return undefined
          if (id === 'file_mails' && isRecord(input.shows)) {
            const shows = input.shows
            const refile = (item: unknown): unknown =>
              isRecord(item) && typeof item.id === 'string' && Array.isArray(shows[item.id])
                ? { ...item, mailboxes: shows[item.id] }
                : item
            const elsewhere = (row: Record<string, unknown>) =>
              typeof row.account === 'string' &&
              typeof input.account === 'string' &&
              row.account !== input.account
            data = {
              ...data,
              rows: data.rows.map((row) => {
                if (!isRecord(row) || elsewhere(row)) return row
                const refiled = refile(row)
                if (!isRecord(refiled))
                  throw new TypeError('Refiling must preserve the mail record')
                return refiled
              }),
            }
            if (!input.leaves) return data
          }
          if (!isRecord(data) || !Array.isArray(data.rows)) return undefined
          const removing = [
            'move_mails',
            'delete_messages',
            'delete_mail',
            'empty_user_mailbox',
            ...FILINGS,
          ].includes(id)
          if (
            !removing ||
            (id === 'move_mails' &&
              (input.mailbox === queryInput.mailbox ||
                (input.mailbox === 'inbox' && queryInput.folder === 'inbox'))) ||
            (FILINGS.includes(id) &&
              (!input.leaves ||
                (input.leaves !== queryInput.mailbox && input.leaves !== queryInput.folder)))
          )
            return undefined
          return {
            ...data,
            rows: data.rows.filter((row) => {
              if (!isRecord(row)) return true
              if (
                typeof queryInput.account === 'string' &&
                typeof input.account === 'string' &&
                input.account !== queryInput.account
              )
                return true
              if (
                typeof row.account === 'string' &&
                typeof input.account === 'string' &&
                row.account !== input.account
              )
                return true
              if (id === 'empty_user_mailbox') return queryInput.mailbox !== input.mailbox
              return !ids.has(row.id)
            }),
          }
        },
      },
    },
  }
}
