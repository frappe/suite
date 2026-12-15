import { describe, expect, it } from 'vitest'

import { upcomingToday } from '@/apps/calendar/utils/upcomingToday'

const row = (id: string, draft: 0 | 1) => ({
  id,
  fromDate: '2026-12-15',
  fromTime: '15:00',
  toDate: '2026-12-15',
  toTime: '16:00',
  draft,
})

describe('upcomingToday', () => {
  it('leaves draft events out while keeping the rest of today', () => {
    const rows = [row('draft', 1), row('saved', 0)]
    expect(upcomingToday(rows, new Date(2026, 11, 15, 9)).map((r) => r.id)).toEqual(['saved'])
  })
})
