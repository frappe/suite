import { afterEach, describe, expect, it } from 'vitest'

import { setCatalog } from '@/platform/translation/translate'

import {
  accountName,
  describeFailure,
  describeProgress,
  describeResult,
  importOrigin,
  summarizeFailure,
  type ProviderImport,
  type SourceOption,
} from './providerImports'

const option = (source: SourceOption['source'], is_upload = false): SourceOption => ({
  source,
  providers: [],
  default_port: null,
  is_upload,
})
const SOURCES = [
  option('IMAP'),
  option('CalDAV'),
  option('CardDAV'),
  option('ManageSieve'),
  option('Maildir', true),
  option('Takeout', true),
]

const row = (fields: Partial<ProviderImport> = {}): ProviderImport => ({
  name: 'imp1',
  account: 'personal',
  source: 'IMAP',
  provider: 'Gmail',
  email_address: 'leo@gmail.com',
  status: 'In Progress',
  stage: 'Reading',
  failure: '',
  results: [],
  progress: 0,
  messages_found: 0,
  messages_read: 0,
  messages_written: 0,
  seconds_left: null,
  retries_left: 0,
  can_resume: false,
  creation: '2026-03-04 10:00:00',
  completed_at: null,
  ...fields,
})
const failed = (fields: Partial<ProviderImport>) => row({ status: 'Failed', stage: '', ...fields })

describe('describeProgress', () => {
  it('names the step, the messages moved and the time left in it', () => {
    expect(
      describeProgress(
        row({ messages_found: 5000, messages_read: 1204 }),
        'leo@example.com',
        SOURCES,
      ),
    ).toEqual({
      step: 'Step 1 of 2: reading your mail from Gmail.',
      detail: '1,204 of 5,000 messages read. A large account can take hours.',
    })
    expect(
      describeProgress(
        row({ stage: 'Copying', messages_found: 5000, messages_written: 3000, seconds_left: 700 }),
        'leo@example.com',
        SOURCES,
      ),
    ).toEqual({
      step: 'Step 2 of 2: copying your mail into leo@example.com.',
      detail: '3,000 of 5,000 messages copied. About 12 minutes left in this step.',
    })
    expect(
      describeProgress(row({ status: 'Queued', stage: '' }), 'leo@example.com', SOURCES),
    ).toEqual({
      step: 'Your import is waiting to start.',
      detail: '',
    })
  })

  it('shows a source without a count by its step alone', () => {
    const contacts = row({ source: 'CardDAV', provider: 'Yahoo' })
    expect(describeProgress(contacts, 'leo@example.com', SOURCES)).toEqual({
      step: 'Step 1 of 2: reading your contacts from Yahoo.',
      detail: 'A large account can take hours.',
    })
    const takeout = row({ source: 'Takeout', provider: 'Other', email_address: '' })
    expect(describeProgress(takeout, 'leo@example.com', SOURCES)).toEqual({
      step: 'Step 1 of 2: reading your Google Takeout archive.',
      detail: 'A large archive can take hours.',
    })
    expect(describeProgress(row(), 'leo@example.com', SOURCES).detail).toBe(
      'Counting your messages. A large account can take hours.',
    )
  })

  it('rounds the time left to what a person reads at a glance', () => {
    const left = (seconds: number) =>
      describeProgress(row({ stage: 'Copying', seconds_left: seconds }), 'leo', SOURCES).detail
    expect([30, 70, 600, 7200].map(left)).toEqual([
      'Less than a minute left in this step.',
      'About a minute left in this step.',
      'About 10 minutes left in this step.',
      'About 2 hours left in this step.',
    ])
  })
})

describe('describeFailure', () => {
  it('says why an import failed and what comes next', () => {
    const cases: [Partial<ProviderImport>, string][] = [
      [
        { failure: 'Provider Refused', provider: 'Other', email_address: 'leo' },
        'Couldn’t reach the server or sign in as leo. Enter the app password again, or start a new import to change the server address.',
      ],
      [
        { failure: 'Provider Refused' },
        'Couldn’t sign in as leo@gmail.com. Check the app password, and that IMAP is turned on for the account.',
      ],
      [
        { failure: 'Provider Refused', source: 'CalDAV' },
        'Couldn’t sign in as leo@gmail.com. Check the app password.',
      ],
      [
        { failure: 'File Refused', source: 'Maildir' },
        'That file can’t be imported. Upload a .zip, .tgz or .tar.gz archive with only files and folders inside.',
      ],
      [
        { failure: 'Timed Out', retries_left: 2 },
        'The import ran out of time. Suite will carry on in a few minutes.',
      ],
      [
        { failure: 'Timed Out', can_resume: true },
        'The import ran out of time. Resume to carry on where it stopped.',
      ],
      [
        { failure: 'Unexpected' },
        'The import stopped. Start a new import to carry on: what is already here is skipped.',
      ],
      [
        {
          failure: 'Incomplete',
          results: [
            { type: 'Mailboxes', copied: 2, skipped: 5, failed: 1 },
            { type: 'Emails', copied: 1204, skipped: 3, failed: 2 },
            { type: 'Contact cards', copied: 80, skipped: 4, failed: 1 },
          ],
        },
        '2 messages and 1 contact couldn’t be copied. Start a new import to try again: what is already here is skipped.',
      ],
      [
        { failure: 'Incomplete', retries_left: 1 },
        'Some of it couldn’t be copied. Suite will try again in a few minutes.',
      ],
    ]
    for (const [fields, text] of cases) expect(describeFailure(failed(fields), SOURCES)).toBe(text)
  })

  it('says the server, not the mailbox, is out of space, and for which step', () => {
    const unpacking = failed({ failure: 'No Room', source: 'Takeout', retries_left: 1 })
    expect(describeFailure(unpacking, SOURCES)).toBe(
      'Suite doesn’t have space to unpack this archive. It will try again in about an hour.',
    )
    expect(summarizeFailure(unpacking, SOURCES)).toBe(
      'Suite doesn’t have space to unpack this archive',
    )
    const copying = failed({ failure: 'No Room', progress: 60 })
    expect(describeFailure(copying, SOURCES)).toBe(
      'Suite doesn’t have space to finish this import. Start a new import later: what is already here is skipped.',
    )
    expect(summarizeFailure(copying, SOURCES)).toBe(
      'Suite doesn’t have space to finish this import',
    )
  })

  it('says nothing for an import that did not fail', () => {
    for (const status of ['Completed', 'Cancelled', 'In Progress'] as const)
      expect(describeFailure(row({ status }), SOURCES)).toBe('')
  })
})

describe('describeResult', () => {
  it('says what a failed import brought as well as why it stopped', () => {
    const results = [{ type: 'Emails' as const, copied: 1204, skipped: 0, failed: 3 }]
    expect(describeResult(failed({ failure: 'Incomplete', results }), SOURCES)).toBe(
      '1,204 messages copied. 3 messages couldn’t be copied.',
    )
    const uncounted = [{ ...results[0], failed: 0 }]
    expect(describeResult(failed({ failure: 'Incomplete', results: uncounted }), SOURCES)).toBe(
      '1,204 messages copied. Some of it couldn’t be copied.',
    )
    expect(describeResult(failed({ failure: 'Timed Out', results }), SOURCES)).toBe(
      '1,204 messages copied. The import ran out of time.',
    )
    expect(
      describeResult(failed({ failure: 'Provider Refused', provider: 'Other' }), SOURCES),
    ).toBe('Couldn’t reach the server or sign in')
  })

  it('says where any other import stands', () => {
    const events = [{ type: 'Calendar events' as const, copied: 12, skipped: 3, failed: 0 }]
    expect(
      [
        row({ status: 'Queued', stage: '' }),
        row({ progress: 45 }),
        row({ messages_found: 5000, messages_read: 3000 }),
        row({ stage: 'Copying', messages_found: 5000, messages_written: 1204 }),
        row({ status: 'Completed', results: events }),
        row({ status: 'Completed' }),
        row({ status: 'Cancelled' }),
      ].map((each) => describeResult(each, SOURCES)),
    ).toEqual([
      'Waiting to start',
      '45%',
      '3,000 of 5,000 messages read',
      '1,204 of 5,000 messages copied',
      '12 events copied',
      'Nothing new',
      'Cancelled before anything was copied',
    ])
  })
})

it('names where an import reads from and the account it goes into', () => {
  expect(importOrigin(row(), SOURCES)).toBe('Gmail')
  expect(
    importOrigin(row({ provider: 'Other', email_address: 'leo@mail.example.com' }), SOURCES),
  ).toBe('leo@mail.example.com')
  expect(importOrigin(row({ source: 'Maildir', provider: 'Other' }), SOURCES)).toBe('Uploaded file')
  const notUploaded = SOURCES.map((each) => ({ ...each, is_upload: false }))
  expect(
    importOrigin(row({ source: 'Maildir', provider: 'Other', email_address: 'leo' }), notUploaded),
  ).toBe('leo')
  expect(() => importOrigin(row(), [])).toThrow('Unknown import source: IMAP')
  const accounts = [{ id: 'personal', _name: 'leo@example.com' }, { id: 'team' }]
  expect(['personal', 'team', 'gone'].map((id) => accountName(accounts, id))).toEqual([
    'leo@example.com',
    'team',
    'gone',
  ])
})

describe('in the person’s language', () => {
  afterEach(() => setCatalog({}))

  it('joins counts and words whole sentences as the translation says', () => {
    setCatalog({
      '{0} and {1}': '{0} et {1}',
      '{0}, {1}': '{0} ; {1}',
      '{0} of {1} messages read.': '{0} messages lus sur {1}.',
    })
    const results = [
      { type: 'Emails' as const, copied: 0, skipped: 0, failed: 2 },
      { type: 'Calendar events' as const, copied: 0, skipped: 0, failed: 1 },
      { type: 'Contact cards' as const, copied: 0, skipped: 0, failed: 1 },
    ]
    expect(describeResult(failed({ failure: 'Incomplete', results }), SOURCES)).toBe(
      '2 messages ; 1 event et 1 contact couldn’t be copied',
    )
    const reading = row({ messages_found: 5000, messages_read: 1204 })
    expect(describeProgress(reading, 'leo', SOURCES).detail).toBe(
      '1,204 messages lus sur 5,000. A large account can take hours.',
    )
  })
})
