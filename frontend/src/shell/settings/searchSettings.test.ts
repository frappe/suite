import { expect, it } from 'vitest'

import { searchSettings } from '@/shell/settings/searchSettings'
import type { VisibleSettingsGroup } from '@/shell/settings/settings'

function body() {
  return Promise.resolve({ render: () => null })
}

const groups: VisibleSettingsGroup[] = [
  {
    label: 'Account',
    tabs: [
      {
        id: 'account.profile',
        label: () => 'Profile',
        icon: '',
        body,
        sections: [{ id: 'erpnext', label: () => 'ERPNext account', condition: () => false }],
      },
    ],
  },
  {
    label: 'Drive',
    tabs: [
      {
        id: 'drive.external-access',
        label: () => 'External access',
        icon: '',
        description: () => 'Open your Drive files in Finder and other file apps.',
        keywords: () => 'WebDAV, API key',
        body,
      },
    ],
  },
  {
    label: 'Mail',
    tabs: [
      {
        id: 'mail.sending',
        label: () => 'Sending',
        icon: '',
        body,
        sections: [
          {
            id: 'signatures',
            label: () => 'Signatures',
            description: () => 'Text added to the end of the messages you send.',
          },
          { id: 'auto-reply', label: () => 'Auto-reply', keywords: () => 'vacation, away' },
        ],
      },
      {
        id: 'mail.advanced',
        label: () => 'Advanced',
        icon: '',
        body,
        sections: [
          {
            id: 'import',
            label: () => 'Import',
            description: () => 'Bring in mail or contacts from a file.',
          },
          { id: 'export', label: () => 'Export', keywords: () => 'download, backup' },
        ],
      },
    ],
  },
  {
    label: 'Calendar',
    tabs: [
      {
        id: 'calendar.advanced',
        label: () => 'Advanced',
        icon: '',
        body,
        sections: [{ id: 'import', label: () => 'Import' }],
      },
    ],
  },
]

function found(query: string) {
  return searchSettings(groups, query).flatMap((group) =>
    group.tabs.map(({ tab, sections }) => {
      const name = tab.label()
      const names = sections.map((section) => section.label()).join(', ')
      return `${group.label} > ${name}: ${names}`
    }),
  )
}

it('lists every tab and no section when nothing is searched for', () => {
  expect(found('  ')).toEqual([
    'Account > Profile: ',
    'Drive > External access: ',
    'Mail > Sending: ',
    'Mail > Advanced: ',
    'Calendar > Advanced: ',
  ])
})
it('finds a section by its label, under each tab that has one', () => {
  expect(found('Import')).toEqual(['Mail > Advanced: Import', 'Calendar > Advanced: Import'])
})
it('finds a section by a keyword that is not on the page', () => {
  expect(found('vacation')).toEqual(['Mail > Sending: Auto-reply'])
})
it('finds a tab by a keyword that is not its name', () => {
  expect(found('webdav')).toEqual(['Drive > External access: '])
})
it('finds a section by a word of the line under its title', () => {
  expect(found('messages')).toEqual(['Mail > Sending: Signatures'])
  expect(found('contacts mail')).toEqual(['Mail > Advanced: Import'])
})
it('finds a tab by a word of the line under its page title', () => {
  expect(found('finder')).toEqual(['Drive > External access: '])
})
it('narrows a section to one app when the app is named too, in any order', () => {
  expect(found('import mail')).toEqual(['Mail > Advanced: Import'])
})
it('finds tabs by name without listing every section under them', () => {
  expect(found('mail')).toEqual(['Mail > Sending: ', 'Mail > Advanced: '])
  expect(found('calendar adv')).toEqual(['Calendar > Advanced: '])
})
it('finds the start of a word, whatever its case', () => {
  expect(found('SIGNAT')).toEqual(['Mail > Sending: Signatures'])
})
it('leaves out a section that is off on this site', () => {
  expect(found('erpnext')).toEqual([])
})
it('finds nothing, and no empty group, when a word matches nowhere', () => {
  expect(searchSettings(groups, 'import zebra')).toEqual([])
})
