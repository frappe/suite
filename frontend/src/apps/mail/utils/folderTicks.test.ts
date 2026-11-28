import { describe, expect, it } from 'vitest'

import { filedOf, folderTicks } from './folderTicks'

const filed = (...ids: string[]) => ({ mailboxes: ids.map((mailbox_id) => ({ mailbox_id })) })
// A thread, as the server sums up where its messages are (see row_summary.py).
const thread = (...messages: ReturnType<typeof filed>[]) => filedOf(messages)

describe('folderTicks', () => {
  it('ticks a folder a thread is in, though its replies are only in Sent', () => {
    const [inbox, cloud] = folderTicks([thread(filed('inbox'), filed('sent'))], ['inbox', 'cloud'])
    expect(inbox.ticked).toBe('all')
    expect(cloud.ticked).toBe('none')
  })

  it('half-ticks a folder only some of the threads are in', () => {
    const [cloud] = folderTicks(
      [thread(filed('inbox', 'cloud')), thread(filed('inbox'))],
      ['cloud'],
    )
    expect(cloud.ticked).toBe('some')
  })

  it('will not untick a folder that is some message’s only one', () => {
    const [inbox, cloud] = folderTicks(
      [thread(filed('inbox')), thread(filed('inbox', 'cloud'))],
      ['inbox', 'cloud'],
    )
    expect(inbox.removable).toBe(false)
    expect(cloud.removable).toBe(true)
  })
})
